/**
 * Profiles with watch progress and a saved list, per account, so every device
 * signed into the account shares them.
 */
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";
import type { Accounts } from "./accounts.ts";
import type { Db } from "./db.ts";
import { failure, HttpError, isObject, json, noContent, readJson, readObject, type Router, text } from "./http.ts";
import type { JsonObject, RequestContext } from "./types.ts";

const MAX_PROFILES = 12;
const MAX_PROGRESS = 5000;
const MAX_PER_REQUEST = 500;
const MAX_KEY_BYTES = 300;
const MAX_LIST = 1000;
/** A full list carries every title's seasons and episodes. */
const MAX_LIST_BYTES = 8 * 1024 * 1024;
const MAX_CACHED_BYTES = 32 * 1024 * 1024;

export const COLORS = ["#d9f680", "#7fd6f6", "#f6a37f", "#c79ff6", "#f6e27f", "#7ff6b5"];

export type Profile = { id: string; name: string; color: string; account?: string };

/** Finds the saved titles to patch: `linked` counts the distinct titles looked at. */
export type Relink = (items: JsonObject[]) => Promise<{
  linked: number;
  updates: { item: JsonObject; patch: JsonObject }[];
}>;

const brotli = promisify(brotliCompress);
const gz = promisify(gzip);

/**
 * True when two saved entries are the same title: the same page on a site, or
 * the same TMDB title. Linking fills in either one later, so one match is
 * enough.
 */
export function sameTitle(a: JsonObject, b: JsonObject): boolean {
  if ((a.kind ?? null) !== (b.kind ?? null)) return false;
  if (a.slug != null && b.slug != null && a.provider != null && a.provider === b.provider) return a.slug === b.slug;
  if (a.tmdbId != null && b.tmdbId != null) return a.tmdbId === b.tmdbId;
  return a.slug == null && b.slug == null && a.tmdbId == null && b.tmdbId == null && a.title === b.title;
}

/** Marks a profile as changed. The time keeps versions unique across re-creation. */
export function touch(db: Db, profile: string) {
  db.run("UPDATE profiles SET version = max(version + 1, ?) WHERE id = ?", Date.now(), profile);
}

export function readList(db: Db, profile: string): JsonObject[] {
  const row = db.get<{ items: string }>("SELECT items FROM lists WHERE profile = ?", profile);
  return row ? (JSON.parse(row.items) as JsonObject[]) : [];
}

export function writeList(db: Db, profile: string, items: JsonObject[]) {
  db.run(
    "INSERT INTO lists (profile, items) VALUES (?, ?) ON CONFLICT DO UPDATE SET items = excluded.items",
    profile,
    JSON.stringify(items),
  );
}

/** Keeps the entry with the newest `at`, whichever order devices report in. */
export function writeProgress(db: Db, profile: string, key: string, at: number, entry: JsonObject): boolean {
  return (
    db.run(
      `INSERT INTO progress (profile, key, at, entry) VALUES (?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET at = excluded.at, entry = excluded.entry WHERE excluded.at >= progress.at`,
      profile,
      key,
      at,
      JSON.stringify(entry),
    ) > 0
  );
}

/** Drops the oldest entries beyond the limit. */
export function trimProgress(db: Db, profile: string) {
  db.run(
    `DELETE FROM progress WHERE profile = ?1 AND key IN
     (SELECT key FROM progress WHERE profile = ?1 ORDER BY at DESC LIMIT -1 OFFSET ${MAX_PROGRESS})`,
    profile,
  );
}

type Cached = { version: number; body: Buffer<ArrayBuffer>; encoded: Map<string, Promise<Buffer<ArrayBuffer>>> };

export class Profiles {
  #db: Db;
  #accounts: Accounts;
  #relink: Relink | undefined;
  /** Ready-made state answers, valid while the profile's version stands. */
  #cache = new Map<string, Cached>();
  #cachedBytes = 0;

  constructor(accounts: Accounts, relink?: Relink) {
    this.#db = accounts.db;
    this.#accounts = accounts;
    this.#relink = relink;
  }

  mount(router: Router) {
    router
      .add("/api/profiles", {
        GET: (_, ctx) => json(ctx.viewer ? this.forAccount(ctx.viewer.accountId) : []),
        POST: (request, ctx) => this.create(request, ctx),
      })
      .add("/api/profiles/:id", { DELETE: (_, ctx, id) => this.remove(ctx, id!) })
      .add("/api/profiles/:id/state", { GET: (request, ctx, id) => this.state(request, ctx, id!) })
      .add("/api/profiles/:id/progress", { POST: (request, ctx, id) => this.progress(request, ctx, id!) })
      .add("/api/profiles/:id/list", {
        PUT: (request, ctx, id) => this.putList(request, ctx, id!),
        PATCH: (request, ctx, id) => this.patchList(request, ctx, id!),
      })
      .add("/api/library/link", {
        POST: async (_, ctx) => {
          if (!ctx.viewer) return failure(401, "Sign in first.");
          const result = await this.relink();
          return result ? json(result) : failure(503, "This server can't link titles.");
        },
      });
  }

  /**
   * The account's profiles. Makes the first one on demand, and gives an owner
   * the profiles from before accounts existed.
   */
  forAccount(accountId: string): Profile[] {
    const mine = () =>
      this.#db.all<Profile>("SELECT id, name, color, account FROM profiles WHERE account = ? ORDER BY seq", accountId);
    const account = this.#accounts.byId(accountId);
    if (!account) return [];
    const orphans =
      account.role === "owner" && this.#db.get("SELECT 1 FROM profiles WHERE account IS NULL") !== undefined;
    const existing = mine();
    if (existing.length > 0 && !orphans) return existing;
    return this.#db.tx(() => {
      if (orphans) this.#db.run("UPDATE profiles SET account = ? WHERE account IS NULL", accountId);
      if (mine().length === 0) {
        const { count } = this.#db.get<{ count: number }>("SELECT count(*) AS count FROM profiles")!;
        this.#insert({ name: account.displayName, color: COLORS[count % COLORS.length]!, account: accountId });
      }
      return mine();
    });
  }

  #insert(input: { name: string; color: string; account: string }): Profile {
    const profile = { id: randomBytes(6).toString("hex"), ...input };
    this.#db.run(
      "INSERT INTO profiles (id, name, color, account, version) VALUES (?, ?, ?, ?, ?)",
      profile.id,
      profile.name,
      profile.color,
      profile.account,
      Date.now(),
    );
    return profile;
  }

  /** The profile's version; throws unless it belongs to the viewer. */
  #owned(ctx: RequestContext, id: string): number {
    const row = this.#db.get<{ version: number }>(
      "SELECT version FROM profiles WHERE id = ? AND account = ?",
      id,
      ctx.viewer?.accountId ?? null,
    );
    // Someone else's profile looks the same as one that doesn't exist.
    if (!row) throw new HttpError(404, "Unknown profile.");
    return row.version;
  }

  #count(accountId: string): number {
    return this.#db.get<{ n: number }>("SELECT count(*) AS n FROM profiles WHERE account = ?", accountId)!.n;
  }

  async create(request: Request, ctx: RequestContext): Promise<Response> {
    if (!ctx.viewer) return failure(401, "Sign in first.");
    const account = ctx.viewer.accountId;
    const name = Array.from(text(await readObject(request), "name").trim()).slice(0, 30).join("");
    if (!name) return failure(400, "Give the profile a name.");
    return this.#db.tx(() => {
      const mine = this.#count(account);
      if (mine >= MAX_PROFILES) return failure(400, "An account can have at most 12 profiles.");
      return json(this.#insert({ name, color: COLORS[mine % COLORS.length]!, account }), 201);
    });
  }

  remove(ctx: RequestContext, id: string): Response {
    this.#owned(ctx, id);
    return this.#db.tx(() => {
      if (this.#count(ctx.viewer!.accountId) <= 1) return failure(400, "Keep at least one profile.");
      this.#db.run("DELETE FROM profiles WHERE id = ?", id);
      this.#db.run("DELETE FROM progress WHERE profile = ?", id);
      this.#db.run("DELETE FROM lists WHERE profile = ?", id);
      this.#forget(id);
      return noContent();
    });
  }

  // -------------------------------------------------------------- state

  /** Progress and saved list, unchanged since last time for the usual visit. */
  async state(request: Request, ctx: RequestContext, id: string): Promise<Response> {
    const version = this.#owned(ctx, id);
    const etag = `W/"${version}"`;
    const headers: Record<string, string> = { "cache-control": "private, no-cache", vary: "accept-encoding, cookie", etag };
    if (request.headers.get("if-none-match")?.includes(etag)) return new Response(null, { status: 304, headers });
    headers["content-type"] = "application/json";
    const cached = this.#read(id, version);
    const accepted = request.headers.get("accept-encoding") ?? "";
    const encoding =
      cached.body.length < 1024 ? null : /\bbr\b/.test(accepted) ? "br" : /\bgzip\b/.test(accepted) ? "gzip" : null;
    if (!encoding) return new Response(cached.body, { headers });
    let encoded = cached.encoded.get(encoding);
    if (!encoded) {
      encoded =
        encoding === "br"
          ? brotli(cached.body, { params: { [constants.BROTLI_PARAM_QUALITY]: 1 } })
          : gz(cached.body, { level: 1 });
      // Quick levels: the answer changes with every save, so it is often made anew.
      cached.encoded.set(encoding, encoded);
    }
    headers["content-encoding"] = encoding;
    return new Response(await encoded, { headers });
  }

  #read(id: string, version: number): Cached {
    const hit = this.#cache.get(id);
    if (hit?.version === version) {
      // Move to the end: the front is what gets dropped first.
      this.#cache.delete(id);
      this.#cache.set(id, hit);
      return hit;
    }
    this.#forget(id);
    // Entries are stored as JSON, so SQLite joins them and nothing is parsed.
    const progress =
      this.#db.get<{ all: string | null }>(
        `SELECT group_concat(json_quote(key) || ':' || entry) AS "all" FROM progress WHERE profile = ?`,
        id,
      )!.all ?? "";
    const list = this.#db.get<{ items: string }>("SELECT items FROM lists WHERE profile = ?", id)?.items ?? "[]";
    const cached: Cached = { version, body: Buffer.from(`{"progress":{${progress}},"list":${list}}`), encoded: new Map() };
    this.#cache.set(id, cached);
    this.#cachedBytes += cached.body.length;
    for (const oldest of this.#cache.keys()) {
      if (this.#cachedBytes <= MAX_CACHED_BYTES || oldest === id) break;
      this.#forget(oldest);
    }
    return cached;
  }

  #forget(id: string) {
    const hit = this.#cache.get(id);
    if (!hit) return;
    this.#cachedBytes -= hit.body.length;
    this.#cache.delete(id);
  }

  /** `{ key: entry, … }`; the newest `at` wins per key. */
  async progress(request: Request, ctx: RequestContext, id: string): Promise<Response> {
    this.#owned(ctx, id);
    const entries = Object.entries(await readObject(request));
    if (entries.length > MAX_PER_REQUEST || entries.some(([key]) => Buffer.byteLength(key) > MAX_KEY_BYTES)) {
      return failure(400, "Too many or too long progress entries.");
    }
    const now = Date.now();
    return this.#db.tx(() => {
      this.#owned(ctx, id);
      let changed = false;
      let grew = false;
      for (const [key, entry] of entries) {
        if (!isObject(entry)) continue;
        const given = Number.isSafeInteger(entry.at) && (entry.at as number) >= 0 ? (entry.at as number) : now;
        // A device whose clock runs ahead must not lock out the others.
        const at = Math.min(given, now);
        grew ||= !this.#db.get("SELECT 1 FROM progress WHERE profile = ? AND key = ?", id, key);
        if (writeProgress(this.#db, id, key, at, { ...entry, at })) changed = true;
      }
      if (grew) trimProgress(this.#db, id);
      if (changed) touch(this.#db, id);
      return noContent();
    });
  }

  // --------------------------------------------------------- saved list

  /** Replaces the saved list. */
  async putList(request: Request, ctx: RequestContext, id: string): Promise<Response> {
    this.#owned(ctx, id);
    const input = await readJson(request, MAX_LIST_BYTES);
    if (!Array.isArray(input)) return failure(422, "Send a list of titles.");
    return this.#db.tx(() => {
      this.#owned(ctx, id);
      writeList(this.#db, id, input.filter(isObject).slice(0, MAX_LIST));
      touch(this.#db, id);
      return noContent();
    });
  }

  /**
   * `{ "set": [title…], "remove": [title…] }` changes only the named titles,
   * so two devices saving at once keep each other's changes. A title already
   * in the list gets the given fields; a new one goes to the front.
   */
  async patchList(request: Request, ctx: RequestContext, id: string): Promise<Response> {
    this.#owned(ctx, id);
    const input = await readObject(request, MAX_LIST_BYTES);
    const titles = (name: string) => {
      const value = input[name] ?? [];
      if (!Array.isArray(value) || !value.every(isObject)) throw new HttpError(422, `"${name}" must be a list of titles.`);
      return value.slice(0, MAX_LIST) as JsonObject[];
    };
    const set = titles("set");
    const remove = titles("remove");
    return this.#db.tx(() => {
      this.#owned(ctx, id);
      let items = readList(this.#db, id);
      if (remove.length) items = items.filter((item) => !remove.some((gone) => sameTitle(item, gone)));
      const added: JsonObject[] = [];
      for (const title of set) {
        const index = items.findIndex((item) => sameTitle(item, title));
        if (index >= 0) items[index] = { ...items[index], ...title };
        else added.push(title);
      }
      writeList(this.#db, id, [...added, ...items].slice(0, MAX_LIST));
      touch(this.#db, id);
      return noContent();
    });
  }

  /** Links every saved title to every site. Null when nothing can link. */
  async relink(): Promise<{ linked: number; updated: number } | null> {
    if (!this.#relink) return null;
    const lists = this.#db.all<{ items: string }>("SELECT items FROM lists");
    const { linked, updates } = await this.#relink(lists.flatMap((l) => JSON.parse(l.items) as JsonObject[]));
    if (!updates.length) return { linked, updated: 0 };
    // Linking takes a while: patch the lists as they are now, field by field,
    // so a title saved or favourited in the meantime is kept.
    const updated = this.#db.tx(() => {
      let count = 0;
      for (const { profile } of this.#db.all<{ profile: string }>("SELECT profile FROM lists")) {
        let changed = 0;
        const items = readList(this.#db, profile).map((item) => {
          const update = updates.find((u) => sameTitle(item, u.item));
          if (!update) return item;
          changed++;
          return { ...item, ...update.patch };
        });
        if (!changed) continue;
        writeList(this.#db, profile, items);
        touch(this.#db, profile);
        count += changed;
      }
      return count;
    });
    return { linked, updated };
  }
}
