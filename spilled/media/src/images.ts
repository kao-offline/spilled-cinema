/** Pictures the browser cannot load itself, from a fixed list of hosts. */
import type { Cache } from "./cache.ts";
import { HttpError } from "./http.ts";
import type { Fetched, Fetcher } from "./outbound.ts";

const HOSTS = ["image.tmdb.org", "assets.fanart.tv"];
const MAX_BYTES = 12 * 1024 * 1024;

export class Images {
  readonly #cache: Cache;
  readonly #fetch: Fetcher;
  readonly #hosts: Set<string>;

  constructor(cache: Cache, fetch: Fetcher, extraHosts: string[] = []) {
    this.#cache = cache;
    this.#fetch = fetch;
    this.#hosts = new Set([...HOSTS, ...extraHosts.map((h) => h.toLowerCase())]);
  }

  async send(address: string | null, signal: AbortSignal): Promise<Response> {
    const url = address && URL.canParse(address) ? new URL(address) : null;
    if (!url) throw new HttpError(400, "Missing or invalid picture address.");
    if (!this.#allowed(url)) throw new HttpError(403, "Pictures from that host are not allowed.");
    url.hash = "";
    const { body, type } = await this.#cache.blob(`image:${url}`, (stop) => this.#load(url, stop), signal);
    return new Response(body as Uint8Array<ArrayBuffer>, {
      headers: {
        "content-type": type,
        "content-length": String(body.byteLength),
        "cache-control": "public, max-age=604800, immutable",
        // An SVG opened on its own could otherwise run scripts as this site.
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        "x-content-type-options": "nosniff",
      },
    });
  }

  async #load(url: URL, signal: AbortSignal) {
    let answer: Fetched;
    try {
      answer = await this.#fetch(url.href, {
        headers: { accept: "image/avif,image/webp,image/*,*/*;q=0.8" },
        signal,
        maxBytes: MAX_BYTES,
        redirects: 3,
        allow: (hop) => this.#allowed(hop),
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw new HttpError(502, "The picture host cannot be reached.");
    }
    if (answer.status !== 200) throw new HttpError(502, `Image host answered ${answer.status}.`);
    if (!answer.type.startsWith("image/")) throw new HttpError(415, "Not an image.");
    return { body: answer.body, type: answer.type };
  }

  #allowed(url: URL): boolean {
    return url.protocol === "https:" && !url.port && !url.username && this.#hosts.has(url.hostname);
  }
}
