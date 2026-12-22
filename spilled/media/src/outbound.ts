/**
 * Requests to other servers: TMDB, Fanart.tv and their picture hosts. Private
 * and reserved addresses are refused at the moment of connecting, on the
 * address actually used, so a name that changes its answer in between gains
 * nothing. Every redirect goes through the same checks.
 */
import { lookup as systemLookup } from "node:dns/promises";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { Agent, request } from "undici";

const unzip = promisify(gunzip);

const blocked = new BlockList();
for (const [address, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) {
  blocked.addSubnet(address, bits, "ipv4");
}
// Only 2000::/3 is public; inside it, 6to4 and Teredo wrap IPv4 addresses.
blocked.addSubnet("2002::", 16, "ipv6");
blocked.addSubnet("2001::", 32, "ipv6");
blocked.addSubnet("2001:db8::", 32, "ipv6");
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");

export function isPrivateAddress(ip: string): boolean {
  const address = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1] ?? ip;
  switch (isIP(address)) {
    case 4:
      return blocked.check(address, "ipv4");
    case 6:
      return !publicV6.check(address, "ipv6") || blocked.check(address, "ipv6");
    default:
      return true;
  }
}

type Address = { address: string; family: number };
/** Finds a host's addresses. Replaceable for tests. */
export type Resolver = (host: string) => Promise<Address[]>;

export type OutboundOptions = {
  /** Only for tests and for networks you run yourself. */
  allowPrivate?: boolean | undefined;
  /** Skips DNS-over-HTTPS. */
  systemDns?: boolean | undefined;
  resolver?: Resolver | undefined;
};

export type Fetched = { status: number; type: string; retryAfter: number; body: Buffer };
export type FetchOptions = {
  headers?: Record<string, string>;
  signal?: AbortSignal | undefined;
  timeout?: number;
  maxBytes?: number;
  /** How many redirects to follow. Headers are sent again, so leave it at 0 with credentials. */
  redirects?: number;
  /** Checked for the address and for every redirect. */
  allow?: (url: URL) => boolean;
};
export type Fetcher = (url: string, options: FetchOptions) => Promise<Fetched>;

const DNS_MS = 5 * 60_000;

export class Outbound {
  #allowPrivate: boolean;
  #resolver: Resolver;
  #agent: Agent;
  #doh = new Agent({ connect: { timeout: 3000 }, headersTimeout: 4000, bodyTimeout: 4000 });
  #names = new Map<string, { until: number; addresses: Promise<Address[]> }>();

  constructor(options: OutboundOptions = {}) {
    this.#allowPrivate = options.allowPrivate ?? false;
    this.#resolver =
      options.resolver ??
      (options.systemDns || this.#allowPrivate ? (host) => systemLookup(host, { all: true }) : (host) => this.#overHttps(host));
    const lookup: LookupFunction = (host, { all, family }, done) => {
      this.#resolve(host).then(
        (found) => {
          const usable = family === 4 || family === 6 ? found.filter((a) => a.family === family) : found;
          if (!usable.length) done(new Error(`No usable address for ${host}.`), "");
          else if (all) done(null, usable);
          else done(null, usable[0]!.address, usable[0]!.family);
        },
        (error: Error) => done(error as NodeJS.ErrnoException, ""),
      );
    };
    this.#agent = new Agent({ connect: { lookup, timeout: 5000 }, connections: 16, keepAliveTimeout: 60_000 });
  }

  /** Reads a whole answer. Only pictures and JSON come through here, so it is bounded. */
  async fetch(address: string, options: FetchOptions = {}): Promise<Fetched> {
    const { headers = {}, timeout = 8000, maxBytes = 8 * 1024 * 1024, redirects = 0, allow } = options;
    const signals = [AbortSignal.timeout(timeout), ...(options.signal ? [options.signal] : [])];
    const signal = AbortSignal.any(signals);
    let url = new URL(address);
    for (let hop = 0; ; hop++) {
      this.#check(url);
      if (allow && !allow(url)) throw new Error(`Refusing ${url.hostname}.`);
      const answer = await request(url, {
        dispatcher: this.#agent,
        signal,
        headers: { "accept-encoding": "gzip", ...headers },
      });
      const { statusCode: status, body } = answer;
      const header = (name: string) => String(answer.headers[name] ?? "");
      if (status >= 300 && status < 400 && header("location")) {
        await body.dump();
        if (hop >= redirects) throw new Error("Too many redirects.");
        url = new URL(header("location"), url);
        continue;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      // Leaving the loop early also ends the request.
      for await (const chunk of body) {
        size += (chunk as Buffer).length;
        if (size > maxBytes) throw new Error("The answer is too large.");
        chunks.push(chunk as Buffer);
      }
      let content = Buffer.concat(chunks);
      if (header("content-encoding") === "gzip") content = await unzip(content, { maxOutputLength: maxBytes });
      return { status, type: header("content-type"), retryAfter: Number(header("retry-after")) || 0, body: content };
    }
  }

  #check(url: URL) {
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Unsupported protocol.");
    // An address written out never reaches the lookup above.
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) && !this.#allowPrivate && isPrivateAddress(host)) throw new Error("Refusing a private address.");
  }

  async #resolve(name: string): Promise<Address[]> {
    const host = name.toLowerCase().replace(/\.$/, "");
    const now = performance.now();
    let entry = this.#names.get(host);
    if (!entry || entry.until < now) {
      if (this.#names.size >= 256) this.#names.clear();
      const fresh = { until: now + DNS_MS, addresses: this.#resolver(host) };
      fresh.addresses.catch(() => this.#names.delete(host));
      this.#names.set(host, fresh);
      entry = fresh;
    }
    const addresses = await entry.addresses;
    if (!this.#allowPrivate && (!addresses.length || addresses.some((a) => isPrivateAddress(a.address)))) {
      throw new Error(`Refusing ${host}: it leads to a private address.`);
    }
    return addresses;
  }

  /** DNS-over-HTTPS first, because some providers block TMDB by name. */
  async #overHttps(host: string): Promise<Address[]> {
    try {
      const { statusCode, body } = await request(`https://1.1.1.1/dns-query?name=${encodeURIComponent(host)}&type=A`, {
        dispatcher: this.#doh,
        headers: { accept: "application/dns-json" },
      });
      const answer = (await body.json()) as { Answer?: { type: number; data: string }[] };
      const found = (answer.Answer ?? []).filter((a) => a.type === 1 && isIP(a.data) === 4);
      if (statusCode === 200 && found.length) return found.map((a) => ({ address: a.data, family: 4 }));
    } catch {
      // Fall back to the system's DNS.
    }
    return systemLookup(host, { all: true });
  }

  async close() {
    await Promise.all([this.#agent.destroy(), this.#doh.destroy()]);
  }
}
