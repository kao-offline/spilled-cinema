/**
 * Artwork somebody chose for a title: `artwork.json` in the data folder, in the
 * format it always had. The importer in `spilled/core` writes it too, so it is
 * read again whenever it changed. `links.json` says which TMDB title an address
 * of an earlier version stood for, so choices made back then still count.
 */
import { promises as fs, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Kind } from "./types.ts";

export type Choice = { poster?: string; backdrop?: string; logo?: string };
type Sites = { sites?: { provider?: string; kind?: string; slug?: string }[] };

/** A JSON file that somebody else may replace at any time. */
class Watched<T extends object> {
  readonly path: string;
  #value = {} as T;
  #mark = "";
  #checked = 0;
  constructor(path: string) {
    this.path = path;
  }
  /** Looks at the disk at most once a second. */
  read(now = false): { value: T; changed: boolean } {
    if (!now && Date.now() - this.#checked < 1000) return { value: this.#value, changed: false };
    this.#checked = Date.now();
    let mark = "";
    try {
      const stat = statSync(this.path);
      mark = `${stat.mtimeMs}:${stat.size}`;
      if (mark === this.#mark) return { value: this.#value, changed: false };
      const value: unknown = JSON.parse(readFileSync(this.path, "utf8"));
      if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("not an object");
      this.#value = value as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        if (!this.#mark) return { value: this.#value, changed: false };
        this.#value = {} as T;
      } else {
        console.error(`Could not read ${this.path}:`, (error as Error).message);
        if (now) throw error;
      }
    }
    this.#mark = mark;
    return { value: this.#value, changed: true };
  }
  async write(value: T) {
    const temporary = `${this.path}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(value, null, 2));
    await fs.rename(temporary, this.path);
  }
}

export class ArtworkStore {
  #choices: Watched<Record<string, Choice>>;
  #links: Watched<Record<string, Sites>>;
  #ids = new Map<string, number>();
  #writing: Promise<unknown> = Promise.resolve();

  constructor(dataPath: string) {
    this.#choices = new Watched(join(dataPath, "artwork.json"));
    this.#links = new Watched(join(dataPath, "links.json"));
  }

  /**
   * The choice for a title: under its own key, else one made for an address
   * that `links.json` says is the same TMDB title.
   */
  find(key: string, kind: Kind, tmdbId?: number): Choice | undefined {
    const { value } = this.#choices.read();
    const sites = tmdbId ? (this.#linked()[`${kind}:${tmdbId}`]?.sites ?? []) : [];
    const known = [key, ...sites.map((s) => `${s.provider}/${s.kind}/${s.slug}`)].find((k) => Object.hasOwn(value, k));
    return known === undefined ? undefined : value[known];
  }

  /** The TMDB title that an address of an earlier version stood for. */
  tmdbId(provider: string, kind: Kind, slug: string): number | undefined {
    this.#linked();
    return this.#ids.get(`${provider}/${kind}/${slug}`);
  }

  #linked(): Record<string, Sites> {
    const { value, changed } = this.#links.read();
    if (changed) {
      this.#ids.clear();
      for (const [key, entry] of Object.entries(value)) {
        const id = Number(key.split(":")[1]);
        for (const site of entry?.sites ?? []) if (id) this.#ids.set(`${site.provider}/${site.kind}/${site.slug}`, id);
      }
    }
    return value;
  }

  /** Changes the given pictures and keeps the others; null goes back to the usual ones. */
  choose(key: string, kind: Kind, tmdbId: number | undefined, choice: Choice | null): Promise<void> {
    const work = this.#writing.then(async () => {
      const all = { ...this.#choices.read(true).value };
      // An empty entry, not a missing one: a choice from an earlier version would show up again.
      all[key] = choice ? { ...this.find(key, kind, tmdbId), ...choice } : {};
      await this.#choices.write(all);
      this.#choices.read(true);
    });
    this.#writing = work.catch(() => {});
    return work;
  }
}
