/**
 * TMDB: finding titles, their details, seasons, people, artwork and the rows
 * for the home page. Only the finished answers are cached, not TMDB's own much
 * larger ones. Wide logos and titled backgrounds come from Fanart.tv first.
 */
import type { Cache } from "./cache.ts";
import type { Fetched, Fetcher } from "./outbound.ts";
import { fold } from "./text.ts";
import type { Kind, Meta, Person, TmdbItem } from "./types.ts";

const API = "https://api.themoviedb.org/3";
const IMAGES = "https://image.tmdb.org/t/p";
const FANART = "https://webservice.fanart.tv/v3";
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
/** After a failure, answer "not reachable" straight away for this long. */
const REST_MS = 15_000;

/** TMDB's answers are read defensively, field by field. */
type Raw = any;
export type TmdbOptions = {
  token?: string | undefined;
  key?: string | undefined;
  fanartKey?: string | undefined;
  now?: () => number;
};

/** TMDB could not be asked, which is not the same as "TMDB does not know". */
export class TmdbUnreachable extends Error {}

export type EpisodeMeta = {
  number: number;
  title?: string | undefined;
  overview?: string | undefined;
  still?: string | undefined;
  airDate?: string | undefined;
};
export type SeasonMeta = { number: number; episodes: EpisodeMeta[] };
export type Rail = { id: string; title: string; items: TmdbItem[] };
export type Artwork = { thumb: string; url: string; language: string | null };
export type ArtworkOptions = { posters: Artwork[]; backdrops: Artwork[]; logos: Artwork[] };

const RAILS: { id: string; title: string; path: string; kind?: Kind }[] = [
  { id: "trending", title: "Trending this week", path: "/trending/all/week" },
  { id: "popular-series", title: "Popular series", path: "/tv/popular", kind: "series" },
  { id: "popular-movies", title: "Popular movies", path: "/movie/popular", kind: "movie" },
  { id: "top-series", title: "Top rated series", path: "/tv/top_rated", kind: "series" },
  { id: "top-movies", title: "Top rated movies", path: "/movie/top_rated", kind: "movie" },
  { id: "now-playing", title: "New in cinemas", path: "/movie/now_playing", kind: "movie" },
];

const pathOf = (kind: Kind) => (kind === "movie" ? "movie" : "tv");
const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value : []);
const rating = (value: unknown) => (typeof value === "number" && value > 0 ? value : undefined);

export function image(path: unknown, size: string): string | undefined {
  return typeof path === "string" && path.startsWith("/") ? `${IMAGES}/${size}${path}` : undefined;
}

export function yearOf(value: Raw): string | undefined {
  return /^\d{4}/.exec(value.release_date ?? value.first_air_date ?? "")?.[0];
}

const namesOf = (item: Raw): string[] =>
  [item.title, item.name, item.original_title, item.original_name].filter((n) => typeof n === "string");

/** Cards from a TMDB list: released already, and with a poster. */
export function itemsOf(value: Raw, today: string, kind?: Kind): TmdbItem[] {
  return list(value?.results).flatMap((r) => {
    const of: Kind | undefined = kind ?? (r.media_type === "movie" ? "movie" : r.media_type === "tv" ? "series" : undefined);
    const released = r.release_date ?? r.first_air_date ?? "";
    const poster = image(r.poster_path, "w342");
    const title = text(r.title) ?? text(r.name);
    if (!of || !poster || !title || released.length < 10 || released > today) return [];
    return {
      tmdbId: r.id,
      kind: of,
      title,
      year: yearOf(r),
      poster,
      backdrop: image(r.backdrop_path, "w1280"),
      overview: text(r.overview),
      rating: rating(r.vote_average),
    };
  });
}

/**
 * The entry a name belongs to. Exact names win, most votes first: a bare
 * "Matrix" also names obscure shorts. With a known year, one of the top three
 * will do without a matching name (translated titles).
 */
export function pick(searches: { name: string; results: Raw[] }[], year?: string): number | null {
  const fits = (item: Raw) => {
    const have = yearOf(item);
    return !year || !have || Math.abs(Number(have) - Number(year.slice(0, 4))) <= 1;
  };
  let best: { id: number; votes: number } | undefined;
  for (const { name, results } of searches) {
    const wanted = fold(name);
    for (const item of results) {
      const votes = item.vote_count ?? 0;
      if (fits(item) && namesOf(item).some((n) => fold(n) === wanted) && (!best || votes > best.votes)) {
        best = { id: item.id, votes };
      }
    }
  }
  if (best) return best.id;
  if (!year) return null;
  return searches.flatMap((s) => s.results.slice(0, 3)).find(fits)?.id ?? null;
}

/** English first, then without words, then the rest; most liked within each. */
function bestImage(items: unknown, withText?: boolean): string | undefined {
  const rank = (i: Raw) => (i.iso_639_1 === "en" ? 2 : i.iso_639_1 == null ? 1 : 0);
  const [best] = list(items)
    .filter((i) => withText === undefined || (typeof i.iso_639_1 === "string") === withText)
    .sort((a, b) => rank(b) - rank(a) || (b.vote_count ?? 0) - (a.vote_count ?? 0));
  return image(best?.file_path, "original");
}

function bestFanart(data: Raw, keys: string[], withText = false): string | undefined {
  const rank = (i: Raw) => ({ en: 0, "00": 1, "": 1, cs: 2 })[(i.lang ?? "") as string] ?? 3;
  const [best] = keys
    .flatMap((key) => list(data?.[key]))
    .filter((i) => !withText || (i.lang && i.lang !== "00"))
    .sort((a, b) => rank(a) - rank(b) || Number(b.likes ?? 0) - Number(a.likes ?? 0));
  // Their addresses are often written with http.
  return text(best?.url)?.replace(/^http:/, "https:");
}

export class Tmdb {
  readonly #cache: Cache;
  readonly #fetch: Fetcher;
  readonly #options: TmdbOptions;
  readonly #now: () => number;
  #restUntil = 0;
  /** TMDB refused the read token, so the API key is used instead. */
  #tokenRefused = false;

  constructor(cache: Cache, fetch: Fetcher, options: TmdbOptions) {
    this.#cache = cache;
    this.#fetch = fetch;
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  get enabled(): boolean {
    return Boolean(this.#options.token || this.#options.key);
  }

  /** The TMDB id for a film or series known only by name. */
  find(kind: Kind, names: string[], year?: string): Promise<number | null> {
    const wanted = [...new Map(names.filter((n) => fold(n)).map((n) => [fold(n), n])).values()];
    return this.#cache.json(`find:${kind}:${wanted.map(fold).join("|")}:${year ?? ""}`, 7 * DAY, async (signal) => {
      const searches = wanted.map(async (name) => {
        const found = await this.#get(`/search/${pathOf(kind)}`, { query: name, include_adult: "false" }, signal);
        return { name, results: list(found?.results) };
      });
      return pick(await Promise.all(searches), year);
    });
  }

  search(query: string, signal?: AbortSignal): Promise<TmdbItem[]> {
    return this.#cache.json(`search:${fold(query)}`, DAY, async (stop) => {
      const found = await this.#get("/search/multi", { query, include_adult: "false" }, stop);
      return itemsOf(found, this.#today());
    }, signal);
  }

  meta(kind: Kind, id: number, signal?: AbortSignal): Promise<Meta | null> {
    return this.#cache.json(`meta:${kind}:${id}`, DAY, async (stop) => {
      const query = { append_to_response: "credits,external_ids,images", include_image_language: "en,null" };
      const d = await this.#get(`/${pathOf(kind)}/${id}`, query, stop);
      if (!d) return null;
      const fanart = await this.#fanart(kind, id, d.external_ids?.tvdb_id, stop);
      const movie = kind === "movie";
      const directors = list(d.credits?.crew).filter((c) => c.job === "Director");
      const cast: Person[] = list(d.credits?.cast).slice(0, 12).filter((p) => text(p.name)).map((p) => ({
        id: p.id,
        name: p.name,
        role: text(p.character),
        photo: image(p.profile_path, "w185"),
      }));
      return {
        tmdbId: id,
        imdbId: text(d.imdb_id) ?? text(d.external_ids?.imdb_id),
        title: d.title ?? d.name ?? "",
        overview: text(d.overview),
        poster: image(d.poster_path, "w500"),
        // The hero wants a picture without words, the banner cards one with the title on it.
        backdrop: bestImage(d.images?.backdrops, false) ?? image(d.backdrop_path, "original"),
        logo: bestFanart(fanart, movie ? ["hdmovielogo", "movielogo"] : ["hdtvlogo", "clearlogo"]) ?? bestImage(d.images?.logos),
        banner:
          bestImage(d.images?.backdrops, true) ??
          bestFanart(fanart, movie ? ["moviethumb", "moviebackground"] : ["tvthumb", "showbackground"], true),
        year: yearOf(d),
        rating: rating(d.vote_average) && Math.round(d.vote_average * 10) / 10,
        runtime: d.runtime ?? list(d.episode_run_time)[0],
        genres: list(d.genres).flatMap((g) => text(g.name) ?? []),
        cast,
        directors: [...new Set((directors.length ? directors : list(d.created_by)).flatMap((p) => text(p.name) ?? []))],
      } satisfies Meta;
    }, signal);
  }

  /** Every season with its episodes, without the specials. */
  seasons(id: number, signal?: AbortSignal): Promise<SeasonMeta[]> {
    return this.#cache.json(`seasons:${id}`, 12 * HOUR, async (stop) => {
      // One request brings the list and the first seasons; more only for long shows.
      const append = (numbers: number[]) => ({ append_to_response: numbers.map((n) => `season/${n}`).join(",") });
      const guess = Array.from({ length: 20 }, (_, i) => i + 1);
      const first = await this.#get(`/tv/${id}`, append(guess), stop);
      if (!first) return [];
      const numbers = list(first.seasons).map((s) => s.season_number as number).filter((n) => n > 0);
      const rest = numbers.filter((n) => !guess.includes(n)).slice(0, 200);
      const pages = [first];
      for (let i = 0; i < rest.length; i += 20) pages.push(await this.#get(`/tv/${id}`, append(rest.slice(i, i + 20)), stop));
      return numbers.flatMap((number) => {
        const episodes = pages.flatMap((page) => list(page?.[`season/${number}`]?.episodes));
        if (!episodes.length) return [];
        return {
          number,
          episodes: episodes.map((e) => ({
            number: e.episode_number,
            title: text(e.name),
            overview: text(e.overview),
            still: image(e.still_path, "w300"),
            airDate: text(e.air_date),
          })),
        };
      });
    }, signal);
  }

  item(kind: Kind, id: number, signal?: AbortSignal): Promise<TmdbItem | null> {
    return this.#cache.json(`item:${kind}:${id}`, DAY, async (stop) => {
      const d = await this.#get(`/${pathOf(kind)}/${id}`, {}, stop);
      if (!d) return null;
      return {
        tmdbId: id,
        kind,
        title: d.title ?? d.name ?? "",
        year: yearOf(d),
        poster: image(d.poster_path, "w342"),
        backdrop: image(d.backdrop_path, "w1280"),
        overview: text(d.overview),
        rating: rating(d.vote_average),
      };
    }, signal);
  }

  /** The rows for discovery. A row that fails is left out; all of them failing is an error. */
  async rails(signal?: AbortSignal): Promise<Rail[]> {
    const rows = await Promise.allSettled(
      RAILS.map(({ id, title, path, kind }) =>
        this.#cache.json(`rail:${id}`, 6 * HOUR, async (stop) => {
          const items = itemsOf(await this.#get(path, {}, stop), this.#today(), kind);
          return { id, title, items } satisfies Rail;
        }, signal),
      ),
    );
    const failed = rows.find((r) => r.status === "rejected");
    if (failed && rows.every((r) => r.status === "rejected")) throw failed.reason;
    return rows.flatMap((r) => (r.status === "fulfilled" && r.value.items.length ? r.value : []));
  }

  /** Every poster, backdrop and logo TMDB has, for the artwork picker. */
  images(kind: Kind, id: number, signal?: AbortSignal): Promise<ArtworkOptions | null> {
    return this.#cache.json(`images:${kind}:${id}`, DAY, async (stop) => {
      const d = await this.#get(`/${pathOf(kind)}/${id}/images`, { include_image_language: "en,cs,sk,null" }, stop);
      if (!d) return null;
      const options = (items: unknown, small: string, large: string) =>
        list(items).slice(0, 60).flatMap((i) => {
          const thumb = image(i.file_path, small);
          const url = image(i.file_path, large);
          return thumb && url ? { thumb, url, language: text(i.iso_639_1) ?? null } : [];
        });
      return {
        posters: options(d.posters, "w185", "w500"),
        backdrops: options(d.backdrops, "w300", "w1280"),
        logos: options(d.logos, "w300", "w500"),
      };
    }, signal);
  }

  /** A person with their best-known films and series. */
  person(id: number, signal?: AbortSignal) {
    return this.#cache.json(`person:${id}`, 7 * DAY, async (stop) => {
      const d = await this.#get(`/person/${id}`, { append_to_response: "combined_credits" }, stop);
      if (!d) return null;
      const known = [
        ...list(d.combined_credits?.cast),
        ...list(d.combined_credits?.crew).filter((c) => c.job === "Director"),
      ]
        .filter((c) => c.poster_path && (c.media_type === "movie" || c.media_type === "tv"))
        .sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0));
      const seen = new Set<string>();
      const credits = known.filter((c) => {
        const key = `${c.media_type}:${c.id}`;
        return !seen.has(key) && seen.add(key);
      });
      return {
        id,
        name: d.name as string,
        biography: text(d.biography) ?? null,
        photo: image(d.profile_path, "h632") ?? null,
        born: text(d.birthday) ?? null,
        place: text(d.place_of_birth) ?? null,
        knownFor: text(d.known_for_department) ?? null,
        credits: credits.slice(0, 40).map((c): TmdbItem => ({
          tmdbId: c.id,
          kind: c.media_type === "movie" ? "movie" : "series",
          title: c.title ?? c.name ?? "",
          year: yearOf(c),
          poster: image(c.poster_path, "w342"),
          overview: text(c.character) ? `as ${c.character}` : text(c.job),
          rating: rating(c.vote_average),
        })),
      };
    }, signal);
  }

  #today() {
    return new Date(this.#now()).toISOString().slice(0, 10);
  }

  /** TMDB's answer; null when it has no such thing. */
  async #get(path: string, query: Record<string, string>, signal: AbortSignal): Promise<Raw> {
    const { key } = this.#options;
    const token = this.#tokenRefused ? undefined : this.#options.token;
    if (!token && !key) throw new TmdbUnreachable("TMDB is not set up on this server.");
    if (this.#now() < this.#restUntil) throw new TmdbUnreachable("TMDB cannot be reached right now.");
    const params = new URLSearchParams(token ? query : { ...query, api_key: key! });
    const headers: Record<string, string> = { accept: "application/json", ...(token && { authorization: `Bearer ${token}` }) };
    let answer: Fetched;
    try {
      answer = await this.#fetch(`${API}${path}?${params}`, { headers, signal });
    } catch (error) {
      if (signal.aborted) throw error;
      this.#restUntil = this.#now() + REST_MS;
      // Without the cause: its text may hold the address, and so the key.
      throw new TmdbUnreachable("TMDB cannot be reached right now.");
    }
    if (answer.status === 404) return null;
    if (answer.status === 401 && token && key) {
      if (!this.#tokenRefused) console.warn("TMDB refused TMDB_API_READ_TOKEN; using TMDB_API_KEY instead.");
      this.#tokenRefused = true;
      return this.#get(path, query, signal);
    }
    if (answer.status !== 200) {
      this.#restUntil = this.#now() + Math.min(answer.retryAfter * 1000 || REST_MS, 60_000);
      throw new TmdbUnreachable(`TMDB answered ${answer.status}.`);
    }
    return JSON.parse(answer.body.toString("utf8"));
  }

  /** Extra artwork; never a reason to fail. */
  async #fanart(kind: Kind, tmdbId: number, tvdbId: unknown, signal: AbortSignal): Promise<Raw> {
    const { fanartKey } = this.#options;
    if (!fanartKey || (kind === "series" && !tvdbId)) return null;
    try {
      const path = kind === "movie" ? `movies/${tmdbId}` : `tv/${tvdbId}`;
      const answer = await this.#fetch(`${FANART}/${path}`, { headers: { "api-key": fanartKey }, signal, timeout: 3000 });
      return answer.status === 200 ? JSON.parse(answer.body.toString("utf8")) : null;
    } catch {
      return null;
    }
  }
}
