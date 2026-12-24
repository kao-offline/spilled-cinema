/**
 * Your own videos: the media folder and the vault. The folders are read in the
 * background at the start, at every interval, and when asked with `refresh()`.
 */
import { type Dirent, promises as fs } from "node:fs";
import { extname, join, relative } from "node:path";
import { codeOf, type Named, parseName } from "./names.ts";
import { fold, sha256, slugOf, subtitleLabel } from "./text.ts";
import type { Kind } from "./types.ts";

const VIDEO = new Set([".mp4", ".webm", ".m4v", ".mov"]);
const CAPTIONS = new Set([".vtt", ".srt"]);

export type Captions = { track: string; label: string; path: string };
export type Video = {
  id: string;
  title: string;
  path: string;
  captions: Captions[];
  /** When the file was last written, in milliseconds. */
  added: number;
  named: Named;
};
/** A film or a series, with every file that belongs to it. */
export type Entry = {
  kind: Kind;
  slug: string;
  title: string;
  year?: string | undefined;
  tmdbId?: number | undefined;
  added: number;
  /** Best file first, by episode code (`s01e01`) or `movie`. */
  files: Map<string, Video[]>;
};
export type Snapshot = { videos: Video[]; byId: Map<string, Video>; entries: Map<string, Entry> };

/** `media` keeps an empty namespace, so ids match the Rust server's. */
export type Root = { namespace: "" | "vault"; path: string; optional?: boolean | undefined };

export function fileId(namespace: Root["namespace"], path: string): string {
  return sha256(namespace ? `${namespace}:${path.replaceAll("\\", "/")}` : path);
}

export const entryKey = (kind: Kind, slug: string) => `${kind}/${slug}`;

export class Library {
  #roots: Root[];
  #snapshot: Snapshot | undefined;
  #unreadable = false;
  #seenRoots = new Set<Root>();
  #known = new Map<string, number>();
  #timer: NodeJS.Timeout | undefined;
  #interval: number;
  #running: Promise<void> | undefined;
  #again = false;
  #closed = false;
  #onChange: (snapshot: Snapshot) => void;

  constructor(roots: Root[], intervalMs = 60_000, onChange: (snapshot: Snapshot) => void = () => {}) {
    this.#roots = roots;
    this.#interval = intervalMs;
    this.#onChange = onChange;
  }

  /** Available after a complete scan, while the folders remain readable. */
  get current(): Snapshot | undefined {
    return this.#unreadable ? undefined : this.#snapshot;
  }

  get status(): "ready" | "indexing" | "unreadable" {
    if (this.#unreadable) return "unreadable";
    return this.#snapshot ? "ready" : "indexing";
  }

  /** Wait for a scan already in progress, without scheduling another pass. */
  get pending(): Promise<void> | undefined {
    return this.#running;
  }

  /** Reads the folders again. Resolves once what is on disk now is known. */
  refresh(): Promise<void> {
    if (this.#running) {
      this.#again = true;
      return this.#running;
    }
    clearTimeout(this.#timer);
    this.#running = this.#index().finally(() => {
      this.#running = undefined;
      if (this.#closed) return;
      this.#timer = setTimeout(() => void this.refresh(), this.#interval);
      this.#timer.unref();
    });
    return this.#running;
  }

  close() {
    this.#closed = true;
    clearTimeout(this.#timer);
  }

  async #index() {
    do {
      this.#again = false;
      const known = new Map<string, number>();
      const videos: Video[] = [];
      try {
        for (const root of this.#roots) await this.#walk(root, root.path, known, videos);
      } catch (error) {
        if (!this.#closed && !this.#unreadable) console.warn("Could not read the library folders.", error);
        this.#unreadable = true;
        continue;
      }
      if (this.#closed) return;
      this.#known = known;
      const recovered = this.#unreadable;
      this.#unreadable = false;
      const order = new Map(videos.map((v) => [v, v.title.toLowerCase()]));
      const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
      videos.sort((a, b) => compare(order.get(a)!, order.get(b)!) || compare(a.id, b.id));
      if (!recovered && this.#snapshot && same(this.#snapshot.videos, videos)) continue;
      if (this.#snapshot?.videos.length !== videos.length) console.log(`Your files: ${videos.length} videos.`);
      this.#snapshot = { videos, byId: new Map(videos.map((v) => [v.id, v])), entries: group(videos) };
      this.#onChange(this.#snapshot);
    } while (this.#again);
  }

  async #walk(root: Root, folder: string, known: Map<string, number>, out: Video[]) {
    let items: Dirent[];
    try {
      items = await fs.readdir(folder, { withFileTypes: true });
    } catch (error) {
      // The default legacy vault may never have existed on a fresh install.
      if (folder === root.path && root.optional && !this.#seenRoots.has(root) && isMissing(error)) return;
      throw error;
    }
    if (folder === root.path) this.#seenRoots.add(root);
    const captions = new Map<string, Captions[]>();
    const stems = new Set<string>();
    const found: { name: string; stem: string }[] = [];
    for (const item of items) {
      // Links are not followed: they could lead out of the folder.
      if (!item.isFile()) continue;
      const extension = extname(item.name);
      if (!VIDEO.has(extension.toLowerCase())) continue;
      const stem = item.name.slice(0, -extension.length);
      stems.add(stem);
      found.push({ name: item.name, stem });
    }
    for (const item of found.length ? items : []) {
      const extension = extname(item.name);
      if (!item.isFile() || !CAPTIONS.has(extension.toLowerCase())) continue;
      // "Film.czech.srt" belongs to "Film.mp4".
      const name = item.name.slice(0, -extension.length);
      let stem = name;
      while (!stems.has(stem) && stem.includes(".")) stem = stem.slice(0, stem.lastIndexOf("."));
      if (!stems.has(stem)) continue;
      const track = name.slice(stem.length + 1).toLowerCase();
      const list = captions.get(stem) ?? [];
      captions.set(stem, list);
      const other = list.find((c) => c.track === track);
      const path = join(folder, item.name);
      if (!other) list.push({ track, label: subtitleLabel(track), path });
      // WebVTT needs no converting.
      else if (extension.toLowerCase() === ".vtt") other.path = path;
    }
    for (const { name, stem } of found) {
      const path = join(folder, name);
      let added = this.#known.get(path);
      if (added === undefined) {
        const stat = await fs.stat(path).catch((error: unknown) => {
          if (isMissing(error)) return null; // Removed between listing and stat.
          throw error;
        });
        if (!stat) continue;
        added = Math.round(stat.mtimeMs);
      }
      known.set(path, added);
      const inside = relative(root.path, path);
      out.push({
        id: fileId(root.namespace, inside),
        title: stem,
        path,
        captions: (captions.get(stem) ?? []).sort((a, b) => (a.track < b.track ? -1 : 1)),
        added,
        named: parseName(inside),
      });
    }
    for (const item of items) {
      if (item.isDirectory()) await this.#walk(root, join(folder, item.name), known, out);
    }
  }
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

function same(a: Video[], b: Video[]): boolean {
  const mark = (v: Video) => `${v.id}|${v.captions.map((c) => c.path).join("|")}`;
  return a.length === b.length && a.every((v, i) => mark(v) === mark(b[i]!));
}

export function group(videos: Video[]): Map<string, Entry> {
  const entries = new Map<string, Entry>();
  // "The Office (2005)/…" and "The Office S02E01" are one show, as long as only one year is known.
  const years = new Map<string, Set<string>>();
  for (const { named } of videos) {
    if (named.kind !== "series" || !named.year) continue;
    const name = fold(named.title);
    years.set(name, (years.get(name) ?? new Set()).add(named.year));
  }
  for (const video of videos) {
    const { named } = video;
    let year = named.year;
    if (named.kind === "series" && !year) {
      const known = years.get(fold(named.title));
      if (known?.size === 1) [year] = known;
    }
    const slug = slugOf(named.title, year);
    const key = entryKey(named.kind, slug);
    let entry = entries.get(key);
    if (!entry) {
      entry = { kind: named.kind, slug, title: named.title, year, added: 0, files: new Map() };
      entries.set(key, entry);
    }
    entry.added = Math.max(entry.added, video.added);
    entry.tmdbId ??= named.tmdbId;
    const codes = named.kind === "movie" ? ["movie"] : named.episodes.map((e) => codeOf(named.season!, e));
    for (const code of codes) {
      const files = entry.files.get(code) ?? [];
      files.push(video);
      entry.files.set(code, files);
    }
  }
  // Above 1080p a browser may not manage the file, so that is not better.
  const quality = (v: Video) => Math.min(v.named.height ?? 720, 1080);
  for (const entry of entries.values()) {
    for (const files of entry.files.values()) files.sort((a, b) => quality(b) - quality(a));
  }
  return entries;
}
