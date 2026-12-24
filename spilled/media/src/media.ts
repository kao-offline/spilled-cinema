/** The media service: which address does what. */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { ArtworkStore } from "./artwork.ts";
import { Cache } from "./cache.ts";
import { Catalog, LABELS } from "./catalog.ts";
import type { MediaOptions } from "./config.ts";
import { sendCaptions, sendVideo } from "./files.ts";
import { errorResponse, HttpError, json, notAvailable, readJson } from "./http.ts";
import { Images } from "./images.ts";
import { Library, type Root } from "./library.ts";
import { Outbound } from "./outbound.ts";
import { fold } from "./text.ts";
import { Tmdb } from "./tmdb.ts";
import type { Kind, RequestContext, Service } from "./types.ts";

export type Media = Service & {
  /** Reads the folders again, after a file was added. */
  refresh(): Promise<void>;
};

const EXACT = new Set([
  "/api/stream",
  "/api/subtitles",
  "/api/image",
  "/api/providers",
  "/api/search",
  "/api/discover",
  "/api/library",
  "/health/ready",
]);
const UNDER = ["/api/tmdb/", "/api/person/", "/api/artwork/", "/api/titles/", "/media/"];
const isMine = (path: string) =>
  EXACT.has(path) || UNDER.some((p) => path.startsWith(p)) || /^\/api\/(feeds|downloads)(\/|$)/.test(path);
const RECENT_FEED = { id: "recent", title: "Recently added" };
const INDEX_WAIT_MS = 1500;

export function createMedia(options: MediaOptions): Media {
  mkdirSync(options.dataPath, { recursive: true });
  const cache = new Cache(join(options.dataPath, "media-cache.db"), options.cacheBytes);
  const outbound = new Outbound(options.outbound);
  const fetch = options.fetch ?? outbound.fetch.bind(outbound);
  const tmdb = new Tmdb(cache, fetch, options.tmdb ?? {});
  const images = new Images(cache, fetch, options.imageHosts);
  const roots: Root[] = [];
  if (options.mediaRoot) roots.push({ namespace: "", path: options.mediaRoot });
  if (options.vaultPath) roots.push({ namespace: "vault", path: options.vaultPath, optional: options.allowMissingVault });
  const library = new Library(roots, options.indexIntervalMs, () => void catalog.warm().catch(console.error));
  const catalog = new Catalog(() => library.current, tmdb, new ArtworkStore(options.dataPath));

  const libraryError = () =>
    library.status === "unreadable"
      ? new HttpError(503, "A library folder could not be read.", "library_unreadable", Math.ceil((options.indexIntervalMs ?? 60_000) / 1000))
      : new HttpError(503, "The library is indexing.", "library_indexing", 1);

  async function snapshot(signal: AbortSignal) {
    if (library.current) return library.current;
    const pending = library.pending;
    if (pending) {
      const timer = new AbortController();
      try {
        await Promise.race([pending, delay(options.indexWaitMs ?? INDEX_WAIT_MS, undefined, { signal: AbortSignal.any([signal, timer.signal]) })]);
      } finally {
        timer.abort();
      }
    }
    if (!library.current) throw libraryError();
    return library.current;
  }

  async function sendFile(request: Request, [id = "", part, ...rest]: string[], track: string | null) {
    const video = (await snapshot(request.signal)).byId.get(id);
    if (!video) throw new HttpError(404, "That file is not in the library.");
    if (part === undefined) return sendVideo(video.path, request);
    if (part !== "captions" || rest.length) throw new HttpError(404, "Not found.");
    const captions = track === null ? video.captions[0] : video.captions.find((c) => c.track === track);
    if (!captions) throw new HttpError(404, "This video has no such subtitles.");
    return sendCaptions(captions.path);
  }

  async function api(request: Request, ctx: RequestContext, url: URL, [name, ...rest]: string[]): Promise<Response> {
    const { signal } = request;
    const query = url.searchParams;
    // Only people with an account here learn what is in your files, unless the owner shares them.
    const mine = ctx.viewer !== null || (options.guestsSeeLibrary?.() ?? false);
    const isGet = request.method === "GET" || request.method === "HEAD";
    const shape = (parts: number) => {
      if (rest.length !== parts) throw new HttpError(404, "Not found.");
    };
    if (name === "stream" || name === "subtitles") throw notAvailable("This server only plays its own files.");
    if (name === "downloads") {
      if (isGet && !rest.length) return json({ ffmpeg: false, jobs: [] });
      throw notAvailable("Downloading to the server isn't available.");
    }
    if (!isGet && !(name === "artwork" && request.method === "PUT")) throw new HttpError(405, "That is not possible here.");

    switch (name) {
      case "image":
        return images.send(query.get("url"), signal);

      case "providers":
        return json(
          [
            ...(roots.length && mine ? [{ id: "library", label: LABELS.library, playable: true, feeds: [RECENT_FEED] }] : []),
            ...(tmdb.enabled ? [{ id: "tmdb", label: LABELS.tmdb, playable: false }] : []),
          ],
          { maxAge: 60 },
        );

      case "library":
        return json((await snapshot(signal)).videos.map((v) => ({ id: v.id, title: v.title, captions: v.captions.length > 0 })));

      case "search": {
        const q = query.get("q")?.trim() ?? "";
        if ([...q].length < 2 || q.length > 120 || !fold(q)) throw new HttpError(400, "Type at least two characters.");
        const provider = query.get("provider");
        if (mine && (!provider || provider === "library" || (provider === "tmdb" && tmdb.enabled))) await snapshot(signal);
        const { results, complete } = await catalog.search(q, mine, provider, signal);
        return json(results, { maxAge: complete ? 60 : 0 });
      }

      case "discover": {
        if (mine && tmdb.enabled) await snapshot(signal);
        const found = await catalog.discover(mine, signal);
        return json(found, { maxAge: found.rails.length ? 60 : 0 });
      }

      case "tmdb": {
        shape(3);
        const [kind, id, action] = rest;
        if (action !== "match") throw new HttpError(404, "Not found.");
        if (mine && tmdb.enabled) await snapshot(signal);
        return json(await catalog.match(kindOf(kind), idOf(id), mine, signal), { maxAge: 60 });
      }

      case "person":
        shape(1);
        return json(await catalog.person(idOf(rest[0]), signal), { maxAge: 3600 });

      case "feeds": {
        if (!rest.length) {
          if (mine) await snapshot(signal);
          const items = mine ? catalog.recent(1).items : [];
          const rows = items.length ? [{ id: `library-${RECENT_FEED.id}`, title: RECENT_FEED.title, wide: false, items }] : [];
          return json(rows, { maxAge: 60 });
        }
        if (!mine || rest.length !== 2 || rest[0] !== "library" || rest[1] !== RECENT_FEED.id) {
          throw notAvailable("There is no such list on this server.");
        }
        await snapshot(signal);
        return json(catalog.recent(Math.max(1, Math.trunc(Number(query.get("page"))) || 1)), { maxAge: 60 });
      }

      case "artwork": {
        shape(3);
        if (!isGet && !ctx.viewer) throw new HttpError(401, "Sign in to change artwork.");
        if (mine && rest[0] === "library") await snapshot(signal);
        const ref = catalog.resolve(rest[0]!, rest[1]!, rest[2]!, mine);
        if (isGet) return json(await catalog.artwork(ref, signal), { maxAge: 3600 });
        await catalog.chooseArtwork(ref, await readJson(request));
        return new Response(null, { status: 204 });
      }

      case "titles": {
        const [provider = "", kind = "", slug = "", code = "", action] = rest;
        if (mine && provider === "library") await snapshot(signal);
        const ref = catalog.resolve(provider, kind, slug, mine);
        const checkFiles = mine && ref.provider === "tmdb";
        if (rest.length === 3) {
          if (checkFiles && tmdb.enabled) await snapshot(signal);
          return json(await catalog.title(ref, mine, signal), { maxAge: 0 });
        }
        if (rest.length === 4 && code === "languages") {
          if (checkFiles) await snapshot(signal);
          return json({ episodes: catalog.languages(ref, Number(query.get("season")), mine) }, { maxAge: 60 });
        }
        shape(5);
        if (checkFiles && (action === "players" || action === "play")) await snapshot(signal);
        if (action === "players") return json({ players: catalog.players(ref, code, mine) }, { maxAge: 60 });
        if (action === "play") {
          return json(catalog.play(ref, code, mine, { source: query.get("source"), skip: query.get("skip") }), { maxAge: 60 });
        }
        // Nothing knows intro times yet, so the player shows no skip button.
        if (action === "skips") return json({ segments: [] }, { maxAge: 60 });
        break;
      }
    }
    throw new HttpError(404, "Not found.");
  }

  async function answer(request: Request, ctx: RequestContext, url: URL): Promise<Response> {
    const [area, ...parts] = url.pathname.slice(1).split("/").map(decode);
    if (area === "api") return api(request, ctx, url, parts);
    if (request.method !== "GET" && request.method !== "HEAD") throw new HttpError(405, "That is not possible here.");
    if (area === "media") return sendFile(request, parts, url.searchParams.get("track"));
    const status = library.status;
    if (status === "ready") return json({ service: "spilled-server", status });
    const { code, retryAfter } = libraryError();
    const response = json({ service: "spilled-server", status, code }, { status: 503 });
    response.headers.set("retry-after", String(retryAfter));
    return response;
  }

  void library.refresh().catch(console.error);

  return {
    refresh: () => library.refresh(),
    async handle(request, ctx) {
      const url = new URL(request.url);
      if (!isMine(url.pathname)) return null;
      try {
        const response = await answer(request, ctx, url);
        return request.method === "HEAD" && response.body ? new Response(null, response) : response;
      } catch (error) {
        // The visitor left; nobody reads this.
        if (request.signal.aborted) return new Response(null, { status: 499 });
        return errorResponse(error);
      }
    },
    async close() {
      library.close();
      catalog.close();
      await outbound.close();
      cache.close();
    },
  };
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    throw new HttpError(400, "That address is not valid.");
  }
}

function kindOf(kind: string | undefined): Kind {
  if (kind !== "series" && kind !== "movie") throw new HttpError(404, "Unknown title type.");
  return kind;
}

function idOf(id: string | undefined): number {
  if (!/^[1-9]\d{0,11}$/.test(id ?? "")) throw new HttpError(400, "Invalid number.");
  return Number(id);
}
