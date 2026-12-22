/**
 * Reads the data folder of the first version (`node.db`, usually in
 * `%APPDATA%\Spilled Server\data`): admins become owners, watchers members,
 * and their libraries become saved lists.
 */
import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Account } from "./accounts.ts";
import { isObject } from "./http.ts";
import type { Secret } from "./password.ts";
import { COLORS } from "./profiles.ts";
import { slug } from "./settings.ts";
import { emptySnapshot, ImportError, readSource, type Snapshot } from "./snapshot.ts";
import type { Json, JsonObject } from "./types.ts";

const FOLDS: Record<string, string> = {
  a: "áäàâ", c: "čç", d: "ď", e: "éěèêë", i: "íìîï", l: "ľĺ", n: "ňñ", o: "óôöò", r: "řŕ", s: "š", t: "ť", u: "úůüùû", y: "ýÿ", z: "ž",
};
const FOLDED = new Map(Object.entries(FOLDS).flatMap(([plain, all]) => [...all].map((c) => [c, plain] as const)));

/** `jan.novak` from "Jan Novák", with a number when that is taken. */
export function loginFrom(name: string, taken: Set<string>): string {
  const folded = Array.from(name.toLowerCase(), (c) => FOLDED.get(c) ?? (/[\p{Alphabetic}\p{N}]/u.test(c) ? c : " ")).join("");
  const made = folded.trim().split(/\s+/).join(".").replace(/[^a-z0-9.]/g, "").slice(0, 30);
  const base = made.length < 2 ? "user" : made;
  let login = base;
  for (let n = 2; taken.has(login); n++) login = `${base}${n}`;
  taken.add(login);
  return login;
}

const object = (value: unknown): JsonObject => (isObject(value) ? value : {});
const objects = (value: unknown) => (Array.isArray(value) ? value.filter(isObject) : []);
const string = (value: unknown) => (typeof value === "string" ? value : undefined);
const whole = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined);
const wholeText = (value: string | undefined) => (value !== undefined && /^\d{1,15}$/.test(value) ? Number(value) : undefined);

function secret(value: unknown): Secret | null {
  const hash = object(value);
  if (hash.algorithm === "argon2id") return string(hash.encoded) ?? null;
  if (hash.algorithm !== "scrypt") return null;
  const { salt, key } = hash;
  const [N, r, p, keyLength] = [whole(hash.N), whole(hash.r), whole(hash.p), whole(hash.keyLength)];
  if (typeof salt !== "string" || typeof key !== "string" || !N || !r || !p || !keyLength) return null;
  return { salt, key, N, r, p, keyLength };
}

const pad = (n: number) => String(n).padStart(2, "0");
const code = (season: number, episode: number) => `s${pad(season)}e${pad(episode)}`;

/** The saved title for a show of the old library. */
export function locate(show: JsonObject): JsonObject {
  const old = string(show.slug) ?? "";
  const movie = show.mediaType === "movie";
  const art = object(show.artwork);
  const meta = object(show.metadata);
  const url = (value: unknown) => (typeof value === "string" && value.startsWith("http") ? value : undefined);
  const poster = url(art.posterUrl) ?? url(show.posterUrl);
  // The same choice the old client made: a clean wide image that is not the
  // poster in another size, the banner with the title in it, and the logo.
  const sizeless = (u: string) => u.replace(/\/t\/p\/(?:w\d+|original)\//g, "/t/p/");
  const posters = [poster, url(show.posterUrl), url(show.homepagePosterUrl)].flatMap((u) => (u ? [sizeless(u)] : []));
  const wide = (...list: unknown[]) => list.map(url).find((u) => u !== undefined && !posters.includes(sizeless(u)));
  const years = string(meta.years) ?? string(meta.year) ?? string(show.years);

  const item: JsonObject = {
    title: show.title ?? null,
    poster: poster ?? null,
    backdrop: wide(art.bannerUrl, art.backdropUrl, show.backdropUrl, show.bannerUrl) ?? null,
    bannerLogo: wide(art.bannerWithLogoUrl, show.bannerWithLogoUrl, show.homepageBannerUrl) ?? null,
    logo: url(art.clearLogoUrl) ?? url(show.clearLogoUrl) ?? null,
    description: string(meta.description) ?? string(show.description) ?? null,
    years: years?.split(" - CSFD")[0]!.trim() ?? null,
    kind: movie ? "movie" : "series",
    favorite: show.isFavorite === true,
    at: whole(show.importedAt) ?? 0,
  };
  // The episode list, so the saved list shows seasons without asking a site.
  const seasons = new Map<number, Json[]>();
  for (const episode of movie ? [] : objects(show.episodes)) {
    const [season, number] = [whole(episode.seasonNumber), whole(episode.episodeNumber)];
    if (season === undefined || number === undefined) continue;
    if (!seasons.has(season)) seasons.set(season, []);
    seasons.get(season)!.push({ code: code(season, number), number, title: episode.episodeTitle ?? null });
  }
  if (seasons.size) item.seasons = [...seasons].sort(([a], [b]) => a - b).map(([number, episodes]) => ({ number, episodes }));

  if (old.startsWith("bombuj-")) {
    item.provider = "bombuj";
    item.slug = old.slice("bombuj-".length);
  } else if (old.startsWith("vidking-")) {
    // That site is gone. The TMDB id opens the title on whichever has it.
    const [, kind = "tv", id = ""] = /^vidking-(?:([^-]*)-)?(.*)$/.exec(old)!;
    item.kind = kind === "movie" ? "movie" : "series";
    item.tmdbId = wholeText(id) ?? 0;
  } else if (old && !old.includes(":")) {
    item.provider = "svetserialu";
    item.slug = old;
  }
  const given = object(show.externalIds).tmdb;
  const tmdb = wholeText(string(given)) ?? whole(given);
  if (tmdb !== undefined) item.tmdbId ??= tmdb;
  return item;
}

/** `serial:tmdb:88329:1:6`, `serial:slug:x:1:2` or `movie:tmdb:9398:1:1` as a new key and entry. */
export function convertProgress(key: string, record: JsonObject, shows: { old: string; item: JsonObject }[]): [string, JsonObject] | null {
  const parts = key.split(":");
  if (parts.length < 5) return null;
  const [media, scheme, id] = parts as [string, string, string];
  const [season, episode] = [wholeText(parts.at(-2)), wholeText(parts.at(-1))];
  if (season === undefined || episode === undefined) return null;
  const kind = media === "movie" ? "movie" : "series";
  const part = kind === "movie" ? "movie" : code(season, episode);
  const number = (value: unknown) => (typeof value === "number" ? value : 0);
  const duration = number(record.duration);
  const entry: JsonObject = {
    kind,
    code: part,
    t: Math.max(0, Math.floor(record.watched === true ? duration : number(record.position))),
    d: Math.max(0, Math.floor(duration)),
    at: whole(record.updatedAt) ?? 0,
    label: kind === "movie" ? null : `S${pad(season)}E${pad(episode)}`,
  };
  const found = shows.find(({ old, item }) =>
    scheme === "tmdb" ? item.tmdbId !== undefined && String(item.tmdbId) === id : item.slug === id || old === id,
  )?.item;
  if (found && typeof found.provider === "string") {
    const { provider, slug, title = null, poster = null } = found;
    return [`${provider}:${found.kind}:${slug}/${part}`, { ...entry, provider, slug: slug!, title, poster }];
  }
  const tmdbId = wholeText(id);
  if (scheme !== "tmdb" || tmdbId === undefined) return null;
  const { title = null, poster = null } = found ?? {};
  return [`tmdb:${kind}:${id}/${part}`, { ...entry, tmdbId, ...(found ? { title, poster } : {}) }];
}

type Rows = Record<"admin_accounts" | "watcher_accounts" | "profiles" | "profile_state", JsonObject[]>;

/** Works on a copy: even reading a database can write files next to it. */
function readRows(folder: string, notes: string[]): Rows {
  const copy = mkdtempSync(join(tmpdir(), "spilled-node-db-"));
  try {
    for (const name of ["node.db", "node.db-wal"]) {
      if (existsSync(join(folder, name))) copyFileSync(join(folder, name), join(copy, name));
    }
    const db = new DatabaseSync(join(copy, "node.db"));
    try {
      const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
      if (!tables.has("admin_accounts") && !tables.has("watcher_accounts")) throw new ImportError("node.db has no accounts in it. Nothing was imported.");
      let damaged = 0;
      const rows = (table: string) =>
        !tables.has(table)
          ? []
          : db.prepare(`SELECT payload FROM ${table}`).all().flatMap(({ payload }) => {
              try {
                const value: unknown = JSON.parse(String(payload));
                if (isObject(value)) return [value];
              } catch {
                // Counted below.
              }
              damaged++;
              return [];
            });
      const all = {
        admin_accounts: rows("admin_accounts"),
        watcher_accounts: rows("watcher_accounts"),
        profiles: rows("profiles"),
        profile_state: rows("profile_state"),
      };
      if (damaged) notes.push(`${damaged} damaged rows in node.db were left out.`);
      return all;
    } finally {
      db.close();
    }
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError(`node.db can't be read (${(error as Error).message}). Stop the old server and try again.`);
  } finally {
    rmSync(copy, { recursive: true, force: true, maxRetries: 5 });
  }
}

export function readLegacyFolder(folder: string): Snapshot {
  const out = emptySnapshot();
  const rows = readRows(folder, out.notes);
  out.time = Math.floor(Math.max(...["node.db", "node.db-wal"].map((f) => statSync(join(folder, f), { throwIfNoEntry: false })?.mtimeMs ?? 0)));

  const taken = new Set<string>();
  const accountOf = new Map<string, Account>();
  const sameName = (a: JsonObject, b: JsonObject) =>
    typeof a.displayName === "string" && typeof b.displayName === "string" && a.displayName.toLowerCase() === b.displayName.toLowerCase();
  const add = (row: JsonObject, old: string, role: Account["role"]) => {
    const displayName = string(row.displayName) ?? old;
    const account: Account = {
      id: `acct_${old.replace(/^(admin_)*(watcher_)*/, "")}`,
      login: loginFrom(displayName, taken),
      displayName,
      role,
      password: secret(row.passwordHash),
      disabled: typeof row.disabledAt === "number",
      createdAt: Math.floor((whole(row.createdAt) ?? 0) / 1000),
      sessionsAfter: 0,
      legacyId: old,
    };
    accountOf.set(old, account);
    out.accounts.push(account);
  };
  for (const row of rows.watcher_accounts) {
    const old = string(row.watcherId);
    if (old) add(row, old, rows.admin_accounts.some((admin) => sameName(admin, row)) ? "owner" : "member");
  }
  for (const row of rows.admin_accounts) {
    const old = string(row.adminId);
    if (!old) continue;
    // People signed in as viewers; the owner had a second, admin login with
    // the same name. One account is left: the viewer's, with owner rights.
    const viewer = accountOf.get(string(rows.watcher_accounts.find((w) => sameName(w, row))?.watcherId) ?? "");
    if (!viewer) {
      add(row, old, "owner");
      continue;
    }
    viewer.password ??= secret(row.passwordHash);
    accountOf.set(old, viewer);
  }
  const locked = out.accounts.filter((a) => a.password === null).map((a) => a.login);
  if (locked.length) out.notes.push(`Without a password until an owner sets one: ${locked.join(", ")}.`);
  out.notes.push(`Logins: ${out.accounts.map((a) => a.login).join(", ")}. The ids from the old server work as logins, too.`);

  const json = (name: string) => {
    const bytes = readSource(join(folder, name));
    if (!bytes) return null;
    try {
      return object(JSON.parse(bytes.toString("utf8").replace(/^\ufeff/, "")));
    } catch {
      throw new ImportError(`${name} is damaged. Nothing was imported.`);
    }
  };
  const config = json("spilled.private.json");
  if (config) {
    const node = object(config.privateNode);
    const may = object(config.publicCapabilities);
    out.settings = {
      name: string(node.nodeName) ?? string(node.networkName) ?? "Spilled Cinema",
      mode: node.enabled === true ? "private" : "public",
      capabilities: {
        search: may.search !== false,
        stream: may.stream !== false,
        library: may.spillshare === true,
        relay: may.relay === true || may.fetch === true,
      },
    };
    const network = slug(string(json("network.json")?.networkName) ?? string(node.networkName) ?? "");
    if (network) out.settings.network = network;
  }

  // Profile ids repeat across accounts (`prof_main`), so both make the key.
  const pair = (account: unknown, profile: unknown) => JSON.stringify([account, profile]);
  const named = new Map(rows.profiles.map((p) => [pair(p.watcherId, p.profileId), string(p.displayName)]));
  const states = [...rows.profile_state];
  const have = new Set(states.map((s) => pair(s.accountId, s.profileId)));
  for (const p of rows.profiles) {
    if (!have.has(pair(p.watcherId, p.profileId))) states.push({ accountId: p.watcherId!, profileId: p.profileId! });
  }
  const real = new Set(states.filter((s) => string(s.profileId)?.[0] !== "$").map((s) => s.accountId));
  const count = new Map<string, number>();
  const short = (id: string, length: number) => id.replace(/[^a-zA-Z0-9]/g, "").slice(0, length);
  for (const state of states) {
    const [profile, owner] = [string(state.profileId), string(state.accountId)];
    const account = accountOf.get(owner ?? "");
    if (!profile || !owner || !account || profile.startsWith("$device:")) continue;
    if (profile === "$library" && real.has(owner)) continue;
    const index = count.get(account.id) ?? 0;
    count.set(account.id, index + 1);
    const id = `legacy-${short(owner, 20)}-${short(profile, 24)}`;
    const name = named.get(pair(owner, profile)) ?? (index === 0 ? account.displayName : `Profile ${index + 1}`);
    out.profiles.push({ id, name, color: COLORS[index % COLORS.length]!, account: account.id });

    const library = objects(object(state.libraryState).shows);
    const shows = library.map((show) => ({ old: string(show.slug) ?? "", item: locate(show) }));
    out.lists.set(id, shows.map((s) => s.item).filter((item) => typeof item.provider === "string" || Number(item.tmdbId) > 0));
    const progress = new Map<string, JsonObject>();
    for (const [key, record] of Object.entries(object(state.playbackProgress))) {
      const converted = convertProgress(key, object(record), shows);
      if (converted) progress.set(...converted);
    }
    // Episodes marked as watched, without a time.
    for (const [i, show] of library.entries()) {
      const { provider, kind = "series", slug, title = null, poster = null } = shows[i]!.item;
      if (typeof provider !== "string") continue;
      for (const episode of objects(show.episodes)) {
        if (episode.watched !== true) continue;
        const part = kind === "movie" ? "movie" : code(whole(episode.seasonNumber) ?? 1, whole(episode.episodeNumber) ?? 1);
        const key = `${provider}:${kind}:${slug}/${part}`;
        if (!progress.has(key)) progress.set(key, { provider, kind, slug: slug!, code: part, title, poster, t: 1, d: 1, at: whole(show.importedAt) ?? 0 });
      }
    }
    out.progress.set(id, [...progress]);
  }
  return out;
}
