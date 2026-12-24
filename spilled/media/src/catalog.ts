/**
 * Titles: your own files with what TMDB knows about them, and TMDB's titles,
 * which can be played when you have the file. An address is
 * `provider/kind/slug`; TMDB's slug is its id.
 */
import type { ArtworkStore, Choice } from "./artwork.ts";
import { HttpError, notAvailable } from "./http.ts";
import { type Entry, entryKey, type Snapshot, type Video } from "./library.ts";
import { codeOf } from "./names.ts";
import { fold, searchScore } from "./text.ts";
import { type Rail, type SeasonMeta, type Tmdb, TmdbUnreachable } from "./tmdb.ts";
import type {
  Alternative,
  Episode,
  FeedItem,
  Kind,
  Language,
  Meta,
  Playback,
  Player,
  Provider,
  SearchResult,
  Season,
  Title,
  TmdbItem,
} from "./types.ts";

export const LABELS: Record<Provider, string> = { library: "Your files", tmdb: "TMDB" };
/** A page about your own file never waits longer than this for TMDB. */
const PATIENCE_MS = 1500;
const WARM_AT_ONCE = 4;
const PAGE = 24;
const ORIGINAL: Language = { id: "original", label: "Original" };

/** What TMDB says about one of your titles, at hand without asking. */
type Known = { id: number; meta: Meta | null };
export type Ref = { provider: Provider; kind: Kind; slug: string };
export type PlayRequest = { source?: string | null; skip?: string | null };

const isId = (slug: string) => /^[1-9]\d{0,11}$/.test(slug);

function parseCode(code: string) {
  const match = /^s(\d{1,3})e(\d{1,4})$/i.exec(code);
  return match && { season: Number(match[1]), episode: Number(match[2]) };
}

export class Catalog {
  readonly #library: () => Snapshot | undefined;
  readonly #tmdb: Tmdb;
  readonly #artwork: ArtworkStore;
  /** By `kind/slug`, and the way back from `kind/TMDB id`. */
  readonly #known = new Map<string, Known>();
  readonly #byTmdb = new Map<string, Entry[]>();
  #warming: AbortController | undefined;

  constructor(library: () => Snapshot | undefined, tmdb: Tmdb, artwork: ArtworkStore) {
    this.#library = library;
    this.#tmdb = tmdb;
    this.#artwork = artwork;
  }

  // ---------------------------------------------------- knowing your files

  /**
   * Looks up every title on TMDB ahead of time, so that search, rows and title
   * pages have posters without waiting. Anything already cached costs nothing.
   */
  async warm(): Promise<void> {
    this.#warming?.abort();
    this.#warming = new AbortController();
    const { signal } = this.#warming;
    const entries = [...(this.#library()?.entries.values() ?? [])];
    const wanted = new Set(entries.map((e) => entryKey(e.kind, e.slug)));
    for (const key of this.#known.keys()) if (!wanted.has(key)) this.#known.delete(key);
    this.#index();
    if (!this.#tmdb.enabled) return;
    const queue = entries.sort((a, b) => b.added - a.added).values();
    const work = async () => {
      for (const entry of queue) {
        if (signal.aborted) return;
        // After a failure, opening the page or a change in the folders tries again.
        const known = await this.#identify(entry).catch(() => undefined);
        if (known && entry.kind === "series") await this.#tmdb.seasons(known.id).catch(() => {});
      }
    };
    await Promise.all(Array.from({ length: WARM_AT_ONCE }, work));
  }

  close() {
    this.#warming?.abort();
  }

  async #identify(entry: Entry): Promise<Known | undefined> {
    if (!this.#tmdb.enabled) return undefined;
    const id = entry.tmdbId ?? (await this.#tmdb.find(entry.kind, [entry.title], entry.year));
    if (!id) return undefined;
    const key = entryKey(entry.kind, entry.slug);
    const before = this.#known.get(key);
    if (before?.id !== id) {
      this.#known.set(key, { id, meta: null });
      this.#index();
    }
    const known = { id, meta: await this.#tmdb.meta(entry.kind, id) };
    this.#known.set(key, known);
    return known;
  }

  #index() {
    this.#byTmdb.clear();
    for (const entry of this.#library()?.entries.values() ?? []) {
      const id = entry.tmdbId ?? this.#known.get(entryKey(entry.kind, entry.slug))?.id;
      if (!id) continue;
      const key = `${entry.kind}/${id}`;
      this.#byTmdb.set(key, [...(this.#byTmdb.get(key) ?? []), entry]);
    }
  }

  #entry({ kind, slug }: Ref): Entry {
    const entry = this.#library()?.entries.get(entryKey(kind, slug));
    if (!entry) throw notAvailable("This title isn't in your files.");
    return entry;
  }

  #own(kind: Kind, tmdbId: number): Entry[] {
    return this.#byTmdb.get(`${kind}/${tmdbId}`) ?? [];
  }

  /** Your entries behind an address of either provider. */
  #entries(ref: Ref, mine: boolean): Entry[] {
    if (ref.provider === "library") return [this.#entry(ref)];
    return mine ? this.#own(ref.kind, Number(ref.slug)) : [];
  }

  // ---------------------------------------------------- addresses

  /** `mine`: whether the visitor may know what is in your files. */
  resolve(provider: string, kind: string, slug: string, mine: boolean): Ref {
    if (kind !== "series" && kind !== "movie") throw new HttpError(404, "Unknown title type.");
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(slug)) throw new HttpError(400, "Invalid title.");
    if (provider === "library") {
      const ref: Ref = { provider, kind, slug };
      if (!mine) throw notAvailable("This title isn't in your files.");
      this.#entry(ref);
      return ref;
    }
    if (provider === "tmdb") {
      if (!isId(slug)) throw new HttpError(400, "Invalid title.");
      return { provider, kind, slug };
    }
    // Saved long ago from a source that is gone: show what TMDB knows about it.
    const id = this.#artwork.tmdbId(provider, kind, slug);
    if (id) return { provider: "tmdb", kind, slug: String(id) };
    throw notAvailable("This source isn't available on this server.");
  }

  // ---------------------------------------------------- title pages

  async title(ref: Ref, mine: boolean, signal?: AbortSignal): Promise<Title> {
    return ref.provider === "library" ? this.#ownTitle(ref) : this.#tmdbTitle(ref, mine, signal);
  }

  async #ownTitle(ref: Ref): Promise<Title> {
    const entry = this.#entry(ref);
    // The lookups go on behind a slow answer, so the next visit has them.
    const known = await withPatience(this.#identify(entry), this.#known.get(entryKey(ref.kind, ref.slug)));
    const details: SeasonMeta[] =
      known && ref.kind === "series" ? await withPatience(this.#tmdb.seasons(known.id), []) : [];
    const seasons = new Map<number, Episode[]>();
    for (const [code, files] of entry.files) {
      const at = parseCode(code);
      if (!at) continue;
      const info = details.find((s) => s.number === at.season)?.episodes.find((e) => e.number === at.episode);
      const episodes = seasons.get(at.season) ?? [];
      seasons.set(at.season, episodes);
      episodes.push({
        code,
        number: at.episode,
        title: info?.title ?? files[0]?.named.episodeTitle,
        overview: info?.overview,
        still: info?.still,
        airDate: info?.airDate,
        playable: true,
      });
    }
    const title = known?.meta?.title || entry.title;
    const meta = known?.meta ? this.#withArtwork(ref, known.id, known.meta) : undefined;
    return {
      provider: "library",
      providerLabel: LABELS.library,
      kind: ref.kind,
      slug: ref.slug,
      title,
      altTitle: fold(title) === fold(entry.title) ? undefined : entry.title,
      years: entry.year ?? meta?.year,
      poster: meta?.poster,
      seasons: [...seasons]
        .sort(([a], [b]) => a - b)
        .map(([number, episodes]) => ({ number, episodes: episodes.sort((a, b) => a.number! - b.number!) })),
      meta,
      alternatives: [],
      playable: true,
    };
  }

  async #tmdbTitle(ref: Ref, mine: boolean, signal?: AbortSignal): Promise<Title> {
    if (!this.#tmdb.enabled) throw notAvailable("TMDB is not set up on this server.");
    const id = Number(ref.slug);
    const [meta, details] = await reach(
      Promise.all([this.#tmdb.meta(ref.kind, id, signal), ref.kind === "series" ? this.#tmdb.seasons(id, signal) : []]),
    );
    if (!meta) throw new HttpError(404, "TMDB does not know this title.");
    const own = this.#entries(ref, mine);
    const shown = this.#withArtwork(ref, id, meta);
    return {
      provider: "tmdb",
      providerLabel: LABELS.tmdb,
      kind: ref.kind,
      slug: ref.slug,
      title: meta.title,
      description: meta.overview,
      years: meta.year,
      poster: shown.poster,
      seasons: details.map(
        ({ number, episodes }): Season => ({
          number,
          episodes: episodes.map((e) => {
            const code = codeOf(number, e.number);
            return { ...e, code, playable: own.some((entry) => entry.files.has(code)) };
          }),
        }),
      ),
      meta: shown,
      alternatives: own.map((e) => alternative("library", e.kind, e.slug)),
      playable: own.length > 0,
    };
  }

  // ---------------------------------------------------- artwork

  /** One key per TMDB title, so a choice shows wherever the title does. */
  #artworkKey(ref: Ref, tmdbId: number | undefined): string {
    return tmdbId ? `tmdb/${ref.kind}/${tmdbId}` : `${ref.provider}/${ref.kind}/${ref.slug}`;
  }

  #withArtwork(ref: Ref, tmdbId: number, meta: Meta): Meta {
    const { poster, backdrop, logo } = this.#artwork.find(this.#artworkKey(ref, tmdbId), ref.kind, tmdbId) ?? {};
    return { ...meta, ...(poster && { poster }), ...(backdrop && { backdrop }), ...(logo && { logo }) };
  }

  async #tmdbIdFor(ref: Ref): Promise<number | undefined> {
    if (ref.provider === "tmdb") return Number(ref.slug);
    return (await reach(this.#identify(this.#entry(ref))))?.id;
  }

  async artwork(ref: Ref, signal?: AbortSignal) {
    if (!this.#tmdb.enabled) throw notAvailable("TMDB is not set up on this server.");
    const id = await this.#tmdbIdFor(ref);
    if (!id) throw notAvailable("This title is not matched to TMDB, so there is no other artwork.");
    const images = await reach(this.#tmdb.images(ref.kind, id, signal));
    if (!images) throw notAvailable("TMDB has no artwork for this title.");
    return images;
  }

  async chooseArtwork(ref: Ref, body: Record<string, unknown>): Promise<void> {
    const choice: Choice = {};
    for (const name of ["poster", "backdrop", "logo"] as const) {
      const url = body[name];
      if (url === undefined || url === null) continue;
      if (typeof url !== "string" || url.length > 500 || !/^https:\/\/image\.tmdb\.org\/t\/p\/[\w./-]+$/.test(url)) {
        throw new HttpError(400, "Artwork must come from TMDB.");
      }
      choice[name] = url;
    }
    const reset = body.reset === true;
    if (!reset && !Object.keys(choice).length) throw new HttpError(400, "Choose a picture first.");
    const id = await this.#tmdbIdFor(ref);
    await this.#artwork.choose(this.#artworkKey(ref, id), ref.kind, id, reset ? null : choice);
  }

  // ---------------------------------------------------- search

  #result(entry: Entry): SearchResult {
    const known = this.#known.get(entryKey(entry.kind, entry.slug));
    const ref: Ref = { provider: "library", kind: entry.kind, slug: entry.slug };
    const meta = known?.meta && this.#withArtwork(ref, known.id, known.meta);
    const title = meta?.title || entry.title;
    return {
      ...ref,
      title,
      altTitle: fold(title) === fold(entry.title) ? undefined : entry.title,
      years: entry.year ?? meta?.year,
      poster: meta?.poster,
      playable: true,
    };
  }

  /** `complete` is false when TMDB could not be asked. */
  async search(query: string, mine: boolean, provider?: string | null, signal?: AbortSignal) {
    const results: SearchResult[] = [];
    if (mine && (!provider || provider === "library")) {
      const scored = [...(this.#library()?.entries.values() ?? [])].flatMap((entry) => {
        const known = this.#known.get(entryKey(entry.kind, entry.slug));
        const score = searchScore(query, [entry.title, ...(known?.meta ? [known.meta.title] : [])]);
        return score === null ? [] : { entry, score };
      });
      scored.sort((a, b) => b.score - a.score || b.entry.added - a.entry.added);
      results.push(...scored.slice(0, 30).map((s) => this.#result(s.entry)));
    }
    let complete = true;
    if (this.#tmdb.enabled && (!provider || provider === "tmdb")) {
      let items: TmdbItem[] = [];
      try {
        items = await this.#tmdb.search(query, signal);
      } catch (error) {
        if (!(error instanceof TmdbUnreachable)) throw error;
        if (!results.length) throw new HttpError(502, `Search failed. ${error.message}`);
        complete = false;
      }
      const seen = new Set(results.map((r) => entryKey(r.kind, r.slug)));
      for (const item of items) {
        const own = mine ? this.#own(item.kind, item.tmdbId) : [];
        if (own.length && !provider) {
          // Perhaps only TMDB knew it by this name, but it is in your files.
          for (const entry of own) if (!seen.has(entryKey(entry.kind, entry.slug))) results.push(this.#result(entry));
          continue;
        }
        results.push({
          provider: "tmdb",
          kind: item.kind,
          slug: String(item.tmdbId),
          title: item.title,
          years: item.year,
          poster: item.poster,
          playable: own.length > 0,
        });
      }
    }
    return { results: results.slice(0, 30), complete };
  }

  // ---------------------------------------------------- rows

  async discover(mine: boolean, signal?: AbortSignal) {
    if (!this.#tmdb.enabled) return { enabled: false, rails: [] };
    let rails: Rail[] = [];
    try {
      rails = await this.#tmdb.rails(signal);
    } catch (error) {
      if (!(error instanceof TmdbUnreachable)) throw error;
    }
    return {
      enabled: true,
      rails: rails.map((rail) => ({
        ...rail,
        items: rail.items.map((i) => ({ ...i, playable: mine && this.#own(i.kind, i.tmdbId).length > 0 })),
      })),
    };
  }

  /** Your files, newest first. */
  recent(page: number): { items: FeedItem[]; next: number | null } {
    const entries = [...(this.#library()?.entries.values() ?? [])].sort((a, b) => b.added - a.added);
    const start = (page - 1) * PAGE;
    const items = entries.slice(start, start + PAGE).map((entry): FeedItem => {
      const { provider, kind, slug, title, poster, years } = this.#result(entry);
      const tmdbId = entry.tmdbId ?? this.#known.get(entryKey(kind, slug))?.id;
      return { provider, kind, slug, title, tmdbId, image: poster, note: years };
    });
    return { items, next: start + PAGE < entries.length ? page + 1 : null };
  }

  async match(kind: Kind, id: number, mine: boolean, signal?: AbortSignal) {
    if (!this.#tmdb.enabled) throw notAvailable("TMDB is not set up on this server.");
    const item = await reach(this.#tmdb.item(kind, id, signal));
    if (!item) throw new HttpError(404, "TMDB does not know this title.");
    const own = mine ? this.#own(kind, id) : [];
    return {
      item,
      matches: [...own.map((e) => alternative("library", kind, e.slug)), alternative("tmdb", kind, String(id))],
    };
  }

  async person(id: number, signal?: AbortSignal) {
    if (!this.#tmdb.enabled) throw notAvailable("TMDB is not set up on this server.");
    const person = await reach(this.#tmdb.person(id, signal));
    if (!person) throw new HttpError(404, "TMDB does not know this person.");
    return person;
  }

  // ---------------------------------------------------- playing

  #videos(ref: Ref, rawCode: string, mine: boolean): Video[] {
    const at = parseCode(rawCode);
    if (ref.kind === "series" ? !at : rawCode.toLowerCase() !== "movie") throw new HttpError(400, "Invalid episode.");
    const code = at ? codeOf(at.season, at.episode) : "movie";
    const videos = this.#entries(ref, mine).flatMap((e) => e.files.get(code) ?? []);
    if (!videos.length) throw notAvailable(`This ${at ? "episode" : "film"} isn't in your files.`);
    return videos;
  }

  /** Every file of an episode or film, best first. */
  players(ref: Ref, code: string, mine: boolean): Player[] {
    return this.#videos(ref, code, mine).map(playerOf);
  }

  play(ref: Ref, code: string, mine: boolean, { source, skip }: PlayRequest): Playback {
    const videos = this.#videos(ref, code, mine);
    const skipped = new Set((skip ?? "").split(",").filter(Boolean));
    const players = videos.map(playerOf);
    const index = players.findIndex((p) => (source ? p.id === source : !skipped.has(p.host)));
    const player = players[index];
    if (!player && source) throw notAvailable("That file is no longer in your files.");
    if (!player) throw new HttpError(502, "Every file has already been tried.");
    const { id, host, hostLabel, language, subtitles } = player;
    const stream = `/media/${videos[index]!.id}`;
    return { id, stream, kind: "file", host, hostLabel, language, languages: [language], subtitles };
  }

  /** Which languages each episode of a season has. */
  languages(ref: Ref, season: number, mine: boolean): Record<string, Language[]> {
    const codes = this.#entries(ref, mine).flatMap((e) => [...e.files.keys()]);
    return Object.fromEntries(codes.filter((c) => parseCode(c)?.season === season).map((code) => [code, [ORIGINAL]]));
  }
}

function playerOf(video: Video, index: number): Player {
  const { height } = video.named;
  return {
    id: video.id.slice(0, 12),
    provider: "library",
    providerLabel: LABELS.library,
    // Different for each file, so that `skip=` moves on to the next one.
    host: index ? `library-${index + 1}` : "library",
    hostLabel: height ? `${LABELS.library} · ${height}p` : LABELS.library,
    language: ORIGINAL,
    subtitles: video.captions.map((c, i) => ({
      label: c.label,
      url: `/media/${video.id}/captions${i ? `?track=${encodeURIComponent(c.track)}` : ""}`,
      default: i === 0,
    })),
  };
}

function alternative(provider: Provider, kind: Kind, slug: string): Alternative {
  return { provider, providerLabel: LABELS[provider], kind, slug };
}

/** TMDB not answering is the other server's fault: 502, not 500. */
async function reach<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    throw error instanceof TmdbUnreachable ? new HttpError(502, error.message) : error;
  }
}

/** The answer, or `otherwise` when it fails or takes too long. */
async function withPatience<T>(work: Promise<T>, otherwise: T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(resolve, PATIENCE_MS, otherwise);
  });
  try {
    return await Promise.race([work, late]);
  } catch {
    return otherwise;
  } finally {
    clearTimeout(timer);
  }
}
