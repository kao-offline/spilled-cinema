/**
 * Requests to other people's servers. Private and reserved addresses are
 * refused at the moment of connecting, on the address actually used, so a name
 * that changes its answer in between gains nothing. Redirects are never
 * followed.
 */
import { lookup as systemLookup } from "node:dns/promises";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent, type Dispatcher, request } from "undici";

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
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  const address = mapped ?? ip;
  switch (isIP(address)) {
    case 4:
      return blocked.check(address, "ipv4");
    case 6:
      return !publicV6.check(address, "ipv6") || blocked.check(address, "ipv6");
    default:
      return true;
  }
}

export type OutboundOptions = {
  /** Only for tests and for networks you run yourself. */
  allowPrivate?: boolean | undefined;
  /** Skips DNS-over-HTTPS. */
  systemDns?: boolean | undefined;
};

type Address = { address: string; family: number };

export class Outbound {
  #allowPrivate: boolean;
  #systemDns: boolean;
  #agent: Agent;
  #doh = new Agent({ connect: { timeout: 3000 }, headersTimeout: 4000, bodyTimeout: 4000 });
  #cache = new Map<string, { until: number; addresses: Promise<Address[]> }>();

  constructor(options: OutboundOptions = {}) {
    this.#allowPrivate = options.allowPrivate ?? false;
    this.#systemDns = options.systemDns ?? false;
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
    this.#agent = new Agent({
      connect: { lookup, timeout: 10_000 },
      connections: 64,
      keepAliveTimeout: 30_000,
      headersTimeout: 120_000,
      bodyTimeout: 60_000,
    });
  }

  get allowsPrivate(): boolean {
    return this.#allowPrivate;
  }

  /** `base` is an origin; the answer's body streams. */
  async request(
    base: string,
    path: string,
    options: Omit<Dispatcher.RequestOptions, "origin" | "path">,
  ): Promise<Dispatcher.ResponseData> {
    const url = new URL(base);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Unsupported protocol.");
    // An address written out never reaches the lookup above.
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) && !this.#allowPrivate && isPrivateAddress(host)) throw new Error("Refusing a private address.");
    const answer = await request(url.origin + path, { ...options, dispatcher: this.#agent });
    // Whoever reads the body sees its errors. Without this, a body nobody reads
    // to the end would end the whole process instead.
    answer.body.on("error", () => {});
    return answer;
  }

  /** A small JSON answer, or null for anything else. */
  async json(base: string, path: string, options: Omit<Dispatcher.RequestOptions, "origin" | "path">, limit = 64 * 1024) {
    const { statusCode, headers, body } = await this.request(base, path, options);
    let text = "";
    let size = 0;
    for await (const chunk of body.setEncoding("utf8")) {
      size += Buffer.byteLength(chunk as string);
      if (size > limit) {
        body.destroy();
        throw new Error("The answer is too large.");
      }
      text += chunk;
    }
    let value: unknown = null;
    try {
      value = JSON.parse(text);
    } catch {
      // Not JSON.
    }
    return { status: statusCode, headers, value };
  }

  async #resolve(name: string): Promise<Address[]> {
    const host = name.toLowerCase().replace(/\.$/, "");
    if (this.#allowPrivate) return systemLookup(host, { all: true });
    if (host === "localhost" || host.endsWith(".localhost")) throw new Error("Refusing a local host.");
    const now = performance.now();
    let entry = this.#cache.get(host);
    if (!entry || entry.until < now) {
      if (this.#cache.size >= 1024) this.#cache.clear();
      const fresh = { until: now + 60_000, addresses: this.#find(host) };
      fresh.addresses.catch(() => this.#cache.delete(host));
      this.#cache.set(host, fresh);
      entry = fresh;
    }
    const addresses = await entry.addresses;
    if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) {
      throw new Error(`Refusing ${host}: it leads to a private address.`);
    }
    return addresses;
  }

  /** DNS-over-HTTPS first, because some providers answer with block pages. */
  async #find(host: string): Promise<Address[]> {
    if (!this.#systemDns) {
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
    }
    return systemLookup(host, { all: true });
  }

  async close() {
    await Promise.all([this.#agent.destroy(), this.#doh.destroy()]);
  }
}
