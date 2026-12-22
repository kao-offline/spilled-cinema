/** Works out what a video is from its path: a film, or which episode of what. */
import type { Kind } from "./types.ts";

export type Named = {
  kind: Kind;
  title: string;
  year?: string | undefined;
  season?: number | undefined;
  /** Several when one file holds more than one episode. */
  episodes: number[];
  episodeTitle?: string | undefined;
  height?: number | undefined;
  /** From `{tmdb-603}` or `[tmdbid=603]` in the name. */
  tmdbId?: number | undefined;
};

const EPISODE = /(?<![a-z0-9])s(\d{1,3})[ ._-]*e(\d{1,4})((?:[ ._-]*e\d{1,4}|-\d{1,4}(?!\d|p))*)/i;
const CROSS = /(?<![\dx])(\d{1,2})x(\d{2,3})(?!\d)/i;
const SEASON_FOLDER = /^(?:season|series|sezona|sezóna|série|serie|seria|séria|s)[ ._-]*(\d{1,3})$/i;
const LOOSE_EPISODE = /^(?:episode|ep|e|díl|dil|epizoda|časť)?[ ._-]*(\d{1,4})(?!\d|p\b)/i;
const TMDB_TAG = /[[{(]tmdb(?:id)?[-=: ]?(\d+)[\]})]/i;
const RELEASE =
  /(?:^|[\s([])(?:\d{3,4}[pi]|4k|uhd|hdr(?:10)?|web(?:[ -]?(?:dl|rip))?|blu-?ray|b[dr]rip|dvd(?:rip)?|hdtv|hdrip|remux|x26[45]|h ?26[45]|hevc|av1|xvid|aac|ac3|dts|proper|repack|extended|unrated|multi|cz ?dabing|sk ?dabing|dabing|dubbed)(?=$|[\s)\]])/i;

const words = (value: string) => value.replace(TMDB_TAG, " ").replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();
const tidy = (value: string) =>
  value
    .replace(/[[{(][^\])}]*[\])}]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–]+|[\s\-–([{]+$/g, "");

/** "Blade Runner (1982) 1080p BluRay" → "Blade Runner", 1982. */
export function titleAndYear(raw: string): { title: string; year?: string | undefined } {
  let name = words(raw);
  const last = new Date().getFullYear() + 1;
  // The last year counts: "2001 A Space Odyssey (1968)". A year at the very start is the title.
  const years = [...name.matchAll(/(?<=\S.*[\s([])((?:19|20)\d\d)(?=$|[\s)\]])/g)].filter((m) => Number(m[1]) <= last);
  const year = years.at(-1);
  if (year) name = name.slice(0, year.index);
  const release = RELEASE.exec(name);
  if (release && release.index > 0) name = name.slice(0, release.index);
  return { title: tidy(name) || tidy(words(raw)) || words(raw), year: year?.[1] };
}

/** `path` is relative to the media folder, with either kind of slash. */
export function parseName(path: string): Named {
  const folders = path.split(/[\\/]/);
  const stem = folders.pop()!.replace(/\.[^.]+$/, "");
  const parent = folders.at(-1);
  const tmdbId = Number([stem, ...folders.toReversed()].map((part) => TMDB_TAG.exec(part)?.[1]).find(Boolean)) || undefined;
  const lines = /(?<!\d)(\d{3,4})p(?![a-z0-9])/i.exec(stem)?.[1] ?? (/(?<![a-z0-9])(?:4k|uhd)(?![a-z0-9])/i.test(stem) ? "2160" : undefined);
  const height = lines ? Number(lines) : undefined;

  const folderSeason = parent === undefined ? undefined : SEASON_FOLDER.exec(parent.trim())?.[1];
  const marked = EPISODE.exec(stem) ?? CROSS.exec(stem);
  const loose = !marked && folderSeason !== undefined ? LOOSE_EPISODE.exec(stem) : null;
  if (marked || loose) {
    const episodes = [Number(marked ? marked[2] : loose![1])];
    for (const more of marked?.[3]?.matchAll(/\d+/g) ?? []) {
      const next = Number(more[0]);
      // "E01-E03" means the ones in between too.
      for (let n = episodes.at(-1)! + 1; n <= next && episodes.length < 50; n++) episodes.push(n);
    }
    const found = marked ?? loose!;
    const before = marked ? stem.slice(0, marked.index) : "";
    // "Series/The Office/Season 01/…": the show's folder has its cleanest name.
    const folder = folderSeason === undefined ? undefined : folders.at(-2);
    const show = folder ?? (tidy(words(before)) ? before : (parent ?? "Untitled"));
    const after = words(stem.slice(found.index + found[0].length));
    const release = RELEASE.exec(after);
    return {
      kind: "series",
      ...titleAndYear(show),
      season: marked ? Number(marked[1]) : Number(folderSeason),
      episodes,
      episodeTitle: tidy(release ? after.slice(0, release.index) : after) || undefined,
      height,
      tmdbId,
    };
  }

  let named = titleAndYear(stem);
  // "Films/Heat (1995)/heat-disc1.mp4": the folder knows more than the file.
  if (!named.year && parent !== undefined) {
    const folder = titleAndYear(parent);
    if (folder.year) named = folder;
  }
  return { kind: "movie", ...named, episodes: [], height, tmdbId };
}

export const codeOf = (season: number, episode: number) =>
  `s${String(season).padStart(2, "0")}e${String(episode).padStart(2, "0")}`;
