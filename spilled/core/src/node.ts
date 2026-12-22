/** Runs a `(Request) => Response` function behind Node's HTTP server. */
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { BlockList, isIP } from "node:net";
import { failure, webStream } from "./http.ts";

type Fetch = (request: Request, clientIp: string) => Promise<Response>;

/**
 * Finds the real visitor behind a proxy. A forwarded address only counts when
 * the connection comes from a proxy listed in `trusted` (addresses or CIDR
 * ranges), because anyone else can write whatever they like in that header.
 */
export function clientIpReader(trusted: string[]): (peer: string, headers: Headers) => string {
  const list = new BlockList();
  for (const entry of trusted) {
    const [address = "", bits] = entry.trim().split("/");
    const family = isIP(address);
    if (!family) throw new Error(`SPILLED_TRUSTED_PROXIES: "${entry}" is not an address or range.`);
    const type = family === 6 ? "ipv6" : "ipv4";
    if (bits === undefined) list.addAddress(address, type);
    else list.addSubnet(address, Number(bits), type);
  }
  const plain = (ip: string) => ip.replace(/^::ffff:(?=\d+\.)/i, "");
  const isTrusted = (ip: string) => isIP(ip) !== 0 && list.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");
  return (peer, headers) => {
    const direct = plain(peer);
    if (!isTrusted(direct)) return direct;
    const cloudflare = plain(headers.get("cf-connecting-ip")?.trim() ?? "");
    if (isIP(cloudflare)) return cloudflare;
    // The nearest address that is not one of our own proxies.
    const chain = (headers.get("x-forwarded-for") ?? "").split(",").map((ip) => plain(ip.trim()));
    for (const ip of chain.reverse()) {
      if (!isIP(ip)) break;
      if (!isTrusted(ip)) return ip;
    }
    return direct;
  };
}

export function trustedProxies(env: Record<string, string | undefined> = process.env): string[] {
  return (env.SPILLED_TRUSTED_PROXIES ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

export function toNodeListener(fetch: Fetch, options: { trustedProxies?: string[] } = {}): RequestListener {
  const clientIp = clientIpReader(options.trustedProxies ?? trustedProxies());
  return async (req, res) => {
    let response: Response;
    try {
      const request = toRequest(req, res);
      response = request
        ? await fetch(request, clientIp(req.socket.remoteAddress ?? "", request.headers))
        : failure(400, "That request is not valid.");
    } catch (error) {
      if (!res.destroyed) console.error(error);
      response = failure(500, "Something went wrong on the server.");
    }
    try {
      await send(req, res, response);
    } catch {
      // The visitor left, or the upstream broke off mid-answer. The status
      // line is already out, so cutting the connection is the honest signal.
      res.destroy();
    }
  };
}

function toRequest(req: IncomingMessage, res: ServerResponse): Request | null {
  const host = req.headers.host ?? "localhost";
  // Only `/path`: a full address here would replace the host.
  if (!req.url?.startsWith("/") || !/^[\w.:[\]-]+$/.test(host)) return null;
  const headers = new Headers();
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    try {
      headers.append(req.rawHeaders[i]!, req.rawHeaders[i + 1]!);
    } catch {
      return null;
    }
  }
  const method = req.method ?? "GET";
  if (method === "TRACE" || method === "CONNECT") return null;
  const abort = new AbortController();
  // Stops upstream work the moment the visitor goes away.
  res.once("close", () => {
    if (!res.writableFinished) abort.abort();
  });
  const init: RequestInit & { duplex?: "half" } = { method, headers, signal: abort.signal };
  if (method !== "GET" && method !== "HEAD") {
    // Destroying `req` would take the answer down with it.
    init.body = webStream(req, () => void req.resume());
    init.duplex = "half";
  }
  const scheme = "encrypted" in req.socket && req.socket.encrypted ? "https" : "http";
  try {
    return new Request(`${scheme}://${host}${req.url}`, init);
  } catch {
    return null;
  }
}

async function send(req: IncomingMessage, res: ServerResponse, response: Response): Promise<void> {
  const headers: Record<string, string | string[]> = Object.fromEntries(response.headers);
  const cookies = response.headers.getSetCookie();
  if (cookies.length) headers["set-cookie"] = cookies;
  res.writeHead(response.status, headers);
  if (!response.body || req.method === "HEAD") {
    await response.body?.cancel();
    res.end();
    return;
  }
  // Send the headers now: an event stream may not have a first event yet.
  if (headers["content-type"] === "text/event-stream") res.flushHeaders();
  const reader = response.body.getReader();
  const stop = () => void reader.cancel().catch(() => {});
  res.once("close", stop);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done || res.destroyed) break;
      if (!res.write(value)) await drained(res);
    }
    res.end();
  } finally {
    res.off("close", stop);
  }
}

function drained(res: ServerResponse): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      res.off("drain", done);
      res.off("close", done);
      resolve();
    };
    res.once("drain", done);
    res.once("close", done);
  });
}
