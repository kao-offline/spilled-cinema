/** Small helpers around web-standard requests and responses. */
import { isIP } from "node:net";
import type { Readable } from "node:stream";
import type { Json, JsonObject, RequestContext } from "./types.ts";

/** Thrown by handlers; becomes a `{ "error": … }` answer. */
export class HttpError extends Error {
  readonly status: number;
  readonly headers: Record<string, string>;
  constructor(status: number, message: string, headers: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

type HeaderList = Record<string, string> | [string, string][];

export function json(value: unknown, status = 200, headers: HeaderList = {}): Response {
  const response = new Response(JSON.stringify(value), { status, headers });
  response.headers.set("content-type", "application/json");
  // Answers here are about one person; no shared cache may keep them.
  if (!response.headers.has("cache-control")) response.headers.set("cache-control", "no-store");
  return response;
}

export function noContent(headers: HeaderList = {}): Response {
  return new Response(null, { status: 204, headers });
}

export function failure(status: number, message: string, extra: JsonObject = {}, headers: HeaderList = {}): Response {
  return json({ error: message, ...extra }, status, headers);
}

/** Turns a thrown error into an answer without leaking internals. */
export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) return failure(error.status, error.message, {}, error.headers);
  console.error(error);
  return failure(500, "Something went wrong on the server.");
}

/**
 * A Node stream as a web stream. Node's own `Readable.toWeb` throws outside of
 * any handler when data arrives after the reader left, which ends the process.
 */
export function webStream(source: Readable, cancel = () => void source.destroy()): ReadableStream<Uint8Array> {
  let started = false;
  let open = true;
  const finish = (last: () => void) => {
    if (open) last();
    open = false;
  };
  return new ReadableStream<Uint8Array>(
    {
      // Nothing is read before somebody asks for it.
      pull(controller) {
        if (started) return void source.resume();
        started = true;
        source.on("data", (chunk: Uint8Array) => {
          if (!open) return;
          source.pause();
          controller.enqueue(chunk);
        });
        source.on("end", () => finish(() => controller.close()));
        source.on("error", (error) => finish(() => controller.error(error)));
        source.on("close", () => finish(() => controller.error(new Error("The stream broke off."))));
      },
      cancel() {
        open = false;
        cancel();
      },
    },
    { highWaterMark: 0 },
  );
}

export async function readBody(request: Request, limit: number): Promise<Buffer<ArrayBuffer>> {
  if (Number(request.headers.get("content-length")) > limit) throw new HttpError(413, "That request is too large.");
  if (!request.body) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > limit) throw new HttpError(413, "That request is too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

/**
 * Reads a JSON body. Requiring the JSON content type also means a plain HTML
 * form on another site can never produce a request that reaches a handler.
 */
export async function readJson(request: Request, limit = 2 * 1024 * 1024): Promise<Json> {
  const type = request.headers.get("content-type")?.split(";")[0]!.trim().toLowerCase() ?? "";
  if (type !== "application/json" && !/^application\/[^/]+\+json$/.test(type)) {
    throw new HttpError(415, "Send JSON (content-type: application/json).");
  }
  const body = await readBody(request, limit);
  try {
    return JSON.parse(body.toString("utf8")) as Json;
  } catch {
    throw new HttpError(400, "That request is not valid JSON.");
  }
}

export function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function readObject(request: Request, limit?: number): Promise<JsonObject> {
  const value = await readJson(request, limit);
  if (!isObject(value)) throw new HttpError(422, "Send a JSON object.");
  return value;
}

export function text(input: JsonObject, name: string): string {
  const value = input[name];
  if (typeof value !== "string") throw new HttpError(422, `"${name}" must be text.`);
  return value;
}

export function optionalText(input: JsonObject, name: string): string | undefined {
  return input[name] == null ? undefined : text(input, name);
}

export function optionalFlag(input: JsonObject, name: string): boolean | undefined {
  const value = input[name];
  if (value == null) return undefined;
  if (typeof value !== "boolean") throw new HttpError(422, `"${name}" must be true or false.`);
  return value;
}

/** Every value sent for a cookie: a request can carry the same name twice. */
export function cookieValues(headers: Headers, name: string): string[] {
  const header = headers.get("cookie");
  if (!header) return [];
  const found: string[] = [];
  for (const part of header.split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) found.push(part.slice(at + 1).trim());
  }
  return found;
}

/** The host the browser sees, port included. */
export function requestHost(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-host")?.split(",")[0]!.trim();
  return (forwarded || request.headers.get("host") || new URL(request.url).host).toLowerCase();
}

export function isHttps(request: Request): boolean {
  return request.headers.get("x-forwarded-proto")?.split(",")[0]!.trim() === "https" || request.url.startsWith("https:");
}

/** A cookie the page's scripts can't read and other sites can't send along. */
export function setCookie(request: Request, name: string, value: string, maxAge: number): [string, string] {
  const secure = isHttps(request) ? "; Secure" : "";
  return ["set-cookie", `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`];
}

/**
 * True for a state-changing request that another site's page caused. Browsers
 * always say where such a request comes from; requests with neither header are
 * not from a browser page and carry no one's cookies.
 */
export function isCrossSite(request: Request): boolean {
  if (request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS") return false;
  const site = request.headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host !== requestHost(request);
  } catch {
    return true;
  }
}

export function crossSiteResponse(): Response {
  return failure(403, "That request came from another site.");
}

/** One rate-limit bucket per address; an IPv6 customer owns a whole /64. */
export function ipKey(ip: string): string {
  if (isIP(ip) !== 6) return ip;
  if (ip.toLowerCase().startsWith("::ffff:")) return ip.slice(7);
  const [head = "", tail] = ip.split("%")[0]!.split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const groups = tail === undefined ? start : [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill("0"), ...end];
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}

type Handler = (request: Request, ctx: RequestContext, ...params: string[]) => Response | Promise<Response>;
type Methods = Record<string, Handler>;

/** `:name` in a path matches one segment. */
export class Router {
  #exact = new Map<string, Methods>();
  #patterns: { match: RegExp; methods: Methods }[] = [];

  add(path: string, methods: Methods): this {
    if (path.includes(":")) {
      this.#patterns.push({ match: new RegExp(`^${path.replace(/:\w+/g, "([^/]+)")}$`), methods });
    } else {
      this.#exact.set(path, methods);
    }
    return this;
  }

  /** Null when no route has this path. */
  async handle(request: Request, ctx: RequestContext): Promise<Response | null> {
    const path = pathOf(request);
    let methods = this.#exact.get(path);
    let params: string[] = [];
    if (!methods) {
      for (const pattern of this.#patterns) {
        const found = pattern.match.exec(path);
        if (found) {
          methods = pattern.methods;
          params = found.slice(1);
          break;
        }
      }
    }
    if (!methods) return null;
    const handler = methods[request.method === "HEAD" ? "GET" : request.method];
    try {
      if (!handler) {
        return failure(405, "That method isn't supported here.", {}, { allow: Object.keys(methods).join(", ") });
      }
      return await handler(request, ctx, ...params.map(decodeSegment));
    } catch (error) {
      return errorResponse(error);
    }
  }
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new HttpError(400, "That address is not valid.");
  }
}

/** The path of a request without building a URL object. */
export function pathOf(request: Request): string {
  const url = request.url;
  const start = url.indexOf("/", url.indexOf("://") + 3);
  if (start < 0) return "/";
  let end = url.indexOf("?", start);
  if (end < 0) end = url.indexOf("#", start);
  return end < 0 ? url.slice(start) : url.slice(start, end);
}
