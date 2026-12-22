/**
 * Copies another server's data into `core.db`, as often as wanted. Each run
 * remembers what the source had. The next run can then tell which side changed
 * something since: changes made there arrive, changes made here stay, and what
 * was deleted here doesn't come back.
 */
import { copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual as same } from "node:util";
import { type Account, Accounts, seconds } from "./accounts.ts";
import { Db } from "./db.ts";
import { isObject } from "./http.ts";
import { insertPeer, insertRemoteSession } from "./mesh.ts";
import { type Credential, insertCredential } from "./passkey.ts";
import { type Profile, readList, sameTitle, touch, trimProgress, writeList, writeProgress } from "./profiles.ts";
import { type NodeSettings, parseCapabilities, Settings } from "./settings.ts";
import { ImportError, type Snapshot } from "./snapshot.ts";
import type { JsonObject } from "./types.ts";

export type Count = { found: number; added: number; updated: number };
export type Report = { counts: Record<string, Count>; notes: string[] };

/**
 * Imports into the data folder `target`. A dry run does the same work on a
 * copy that is thrown away, so its counts are the real ones.
 */
export function importInto(target: string, from: Snapshot, options: { dryRun?: boolean } = {}): Report {
  if (!options.dryRun) return run(target, from);
  const copy = mkdtempSync(join(tmpdir(), "spilled-dry-run-"));
  try {
    if (existsSync(join(target, "core.db"))) {
      const db = new DatabaseSync(join(target, "core.db"), { readOnly: true });
      try {
        db.prepare("VACUUM INTO ?").run(join(copy, "core.db"));
      } finally {
        db.close();
      }
    }
    if (existsSync(join(target, "artwork.json"))) copyFileSync(join(target, "artwork.json"), join(copy, "artwork.json"));
    return run(copy, from);
  } finally {
    rmSync(copy, { recursive: true, force: true, maxRetries: 5 });
  }
}

function run(target: string, from: Snapshot): Report {
  const db = new Db(join(target, "core.db"));
  try {
    return db.durable(() => new Import(db, target, from).run());
  } finally {
    db.close();
  }
}

/**
 * Field by field: a field changed only there is taken over; one changed here,
 * or on both sides, stays as it is here.
 */
export function merge<T extends object>(base: Partial<T>, here: T, there: T): T {
  const out = { ...here };
  for (const key of new Set([...Object.keys(there), ...Object.keys(base)]) as Set<keyof T>) {
    if (same(there[key], base[key]) || !same(here[key], base[key])) continue;
    if (there[key] === undefined) delete out[key];
    else out[key] = there[key]!;
  }
  return out;
}

/** The saved list after both sides changed it. `base` is undefined the first time. */
export function mergeList(base: JsonObject[] | undefined, here: JsonObject[], there: JsonObject[]): JsonObject[] {
  // The two usual cases, answered without comparing every title with every other.
  if (base ? same(base, there) : !here.length) return base ? here : there;
  const find = (list: JsonObject[], item: JsonObject) => list.find((other) => sameTitle(other, item));
  const before = base ?? [];
  const kept = here.flatMap((item) => {
    const [was, now] = [find(before, item), find(there, item)];
    if (now) return [merge(was ?? {}, item, now)];
    // Taken off the list there. Stays when it was (un)favourited here since.
    return was && (was.favorite === true) === (item.favorite === true) ? [] : [item];
  });
  const fresh = there.filter((item) => !find(here, item) && !find(before, item));
  return [...fresh, ...kept];
}

class Import {
  #db: Db;
  #target: string;
  #from: Snapshot;
  #accounts: Accounts;
  #report: Report = { counts: {}, notes: [] };

  constructor(db: Db, target: string, from: Snapshot) {
    this.#db = db;
    this.#target = target;
    this.#from = from;
    this.#sessionKey();
    this.#accounts = new Accounts(db);
    this.#report.notes.push(...from.notes);
  }

  run(): Report {
    this.#importAccounts();
    this.#importSettings();
    this.#importPasskeys();
    this.#importProfiles();
    this.#importNetwork();
    this.#importArtwork();
    return this.#report;
  }

  #base<T>(kind: string, id: string): T | undefined {
    const row = this.#db.get<{ value: string }>("SELECT value FROM import_base WHERE kind = ? AND id = ?", kind, id);
    return row && (JSON.parse(row.value) as T);
  }

  #remember(kind: string, id: string, value: unknown) {
    this.#db.run(
      `INSERT INTO import_base (kind, id, value) VALUES (?, ?, ?)
       ON CONFLICT DO UPDATE SET value = excluded.value WHERE value <> excluded.value`,
      kind,
      id,
      JSON.stringify(value),
    );
  }

  #count(kind: string, found: number): Count {
    return (this.#report.counts[kind] = { found, added: 0, updated: 0 });
  }

  /**
   * The key becomes the one that signs, in front of our own. Sessions made
   * here then stay valid after switching back, too.
   */
  #sessionKey() {
    if (!this.#from.sessionKey) return;
    this.#db.run(
      "INSERT INTO session_keys (id, key) SELECT coalesce(min(id), 1) - 1, ? FROM session_keys WHERE true ON CONFLICT DO NOTHING",
      this.#from.sessionKey,
    );
  }

  #importAccounts() {
    const count = this.#count("accounts", this.#from.accounts.length);
    const known = this.#db.all<{ id: string }>("SELECT id FROM import_base WHERE kind = 'account'").map(({ id }) => id);
    const ids = new Set(this.#from.accounts.map((a) => a.id));
    if (known.length && !known.some((id) => ids.has(id))) {
      throw new ImportError("This is not the server that was imported before: none of its accounts are in the folder. Nothing was imported.");
    }
    for (const there of this.#from.accounts) {
      const base = this.#base<Account>("account", there.id);
      const here = this.#accounts.byId(there.id);
      if (here) {
        const merged = { ...merge(base ?? {}, here, there), sessionsAfter: Math.max(here.sessionsAfter, there.sessionsAfter) };
        if (!same(merged, here)) {
          this.#accounts.update(merged);
          count.updated++;
        }
      } else if (!base) {
        const holder = this.#accounts.byLogin(there.login);
        if (holder?.login === there.login && !ids.has(holder.id)) {
          throw new ImportError(
            `Both servers have an account called "${there.login}", made separately. Rename or remove one, or import into an empty folder. Nothing was imported.`,
          );
        }
        this.#accounts.insert(there);
        count.added++;
      }
      this.#remember("account", there.id, there);
    }
    // Removed there since the last import. Disabling closes the door as well,
    // and can be undone.
    for (const id of known.filter((id) => !ids.has(id))) {
      const here = this.#accounts.byId(id);
      const otherOwner = this.#accounts.all().some((a) => a.id !== id && a.role === "owner" && !a.disabled);
      if (here && !here.disabled && otherOwner) {
        this.#accounts.update({ ...here, disabled: true });
        this.#report.notes.push(`"${here.login}" was removed on the old server, so it is disabled here. Nothing of it was deleted.`);
      }
      this.#db.run("DELETE FROM import_base WHERE kind = 'account' AND id = ?", id);
    }
  }

  #importSettings() {
    const there = this.#from.settings;
    if (!there) return;
    const base = this.#base<NodeSettings>("settings", "");
    const settings = new Settings(this.#db, there);
    // The first time, the imported server's settings count, not the defaults.
    settings.set(base ? merge(base, settings.get(), there) : there);
    this.#remember("settings", "", there);
  }

  #importPasskeys() {
    const count = this.#count("passkeys", this.#from.passkeys.length);
    let orphans = 0;
    for (const there of this.#from.passkeys) {
      const here = this.#db.get<Credential>("SELECT * FROM passkeys WHERE id = ?", there.id);
      if (here) {
        // The higher counter is the newer one; going back would refuse the device.
        if (there.counter > here.counter) {
          this.#db.run("UPDATE passkeys SET counter = ? WHERE id = ?", there.counter, there.id);
          count.updated++;
        }
      } else if (!this.#accounts.byId(there.account)) {
        orphans++;
        continue;
      } else if (!this.#base("passkey", there.id)) {
        insertCredential(this.#db, there);
        count.added++;
      }
      this.#remember("passkey", there.id, true);
    }
    if (orphans) this.#report.notes.push(`${orphans} passkeys belong to accounts that no longer exist.`);
  }

  #importProfiles() {
    const from = this.#from;
    const profiles = this.#count("profiles", from.profiles.length);
    const titles = this.#count("saved titles", 0);
    const favourites = this.#count("favourites", 0);
    const progress = this.#count("watch progress", 0);
    const favourite = (list: JsonObject[]) => list.filter((item) => item.favorite === true).length;
    const read = (id: string) =>
      this.#db.get<Profile>("SELECT id, name, color, account FROM profiles WHERE id = ?", id);

    for (const there of from.profiles) {
      const { id } = there;
      const row = read(id);
      const here = row && plain(row);
      const base = this.#base<Profile>("profile", id);
      const list = from.lists.get(id) ?? [];
      const entries = from.progress.get(id) ?? [];
      titles.found += list.length;
      favourites.found += favourite(list);
      progress.found += entries.length;
      if (here) {
        const merged = merge(base ?? {}, here, there);
        if (!same(merged, here)) {
          this.#db.run("UPDATE profiles SET name = ?, color = ?, account = ? WHERE id = ?", merged.name, merged.color, merged.account ?? null, id);
          profiles.updated++;
        }
      } else if (base) {
        // Deleted here, with everything in it.
        this.#report.notes.push(`Profile "${there.name}" was deleted here, so it stays deleted.`);
        continue;
      } else {
        this.#db.run("INSERT INTO profiles (id, name, color, account, version) VALUES (?, ?, ?, ?, 0)", id, there.name, there.color, there.account ?? null);
        profiles.added++;
      }
      this.#remember("profile", id, there);

      let changed = !here;
      const old = readList(this.#db, id);
      const next = mergeList(this.#base("list", id), old, list);
      if (!same(old, next)) {
        writeList(this.#db, id, next);
        titles.added += Math.max(0, next.length - old.length);
        titles.updated += next.filter((item) => old.some((o) => sameTitle(o, item) && !same(o, item))).length;
        favourites.added += Math.max(0, favourite(next) - favourite(old));
        changed = true;
      }
      this.#remember("list", id, list);

      let grew = false;
      for (const [key, entry] of entries) {
        const given = typeof entry.at === "number" && entry.at >= 0 ? Math.floor(entry.at) : 0;
        // Like the server does: a clock running ahead must not win forever.
        const at = Math.min(given, from.time);
        const have = this.#db.get<{ at: number }>("SELECT at FROM progress WHERE profile = ? AND key = ?", id, key);
        if (have && have.at >= at) continue;
        writeProgress(this.#db, id, key, at, at === entry.at ? entry : { ...entry, at });
        if (have) progress.updated++;
        else {
          progress.added++;
          grew = true;
        }
        changed = true;
      }
      if (grew) trimProgress(this.#db, id);
      if (changed) touch(this.#db, id);
    }
    const ids = new Set(from.profiles.map((p) => p.id));
    const lost = [...new Set([...from.lists.keys(), ...from.progress.keys()])].filter((id) => !ids.has(id));
    if (lost.length) this.#report.notes.push(`${lost.length} lists or progress sets belong to profiles that no longer exist there.`);
  }

  #importNetwork() {
    const peers = this.#count("other servers", this.#from.peers.length);
    for (const peer of this.#from.peers) {
      const [network, seenAt] = [String(peer.network), Number(peer.seenAt) || 0];
      const here = this.#db.get<{ key: string | null; seen_at: number }>("SELECT key, seen_at FROM peers WHERE network = ?", network);
      if (here && (here.key !== null || here.seen_at >= seenAt)) continue;
      insertPeer(this.#db, {
        network,
        name: String(peer.name),
        url: String(peer.url),
        mode: peer.mode === "public" ? "public" : "private",
        capabilities: parseCapabilities(isObject(peer.capabilities) ? peer.capabilities : undefined),
        key: null,
        seenAt,
      });
      if (here) peers.updated++;
      else peers.added++;
    }
    const sessions = this.#count("sign-ins on other servers", this.#from.remoteSessions.size);
    for (const [id, session] of this.#from.remoteSessions) {
      // Signed out here since: stays signed out.
      if (this.#base("remote session", id)) continue;
      const { network, url, cookie } = session;
      if (insertRemoteSession(this.#db, { id, network, url, key: null, cookie, used_at: seconds() })) sessions.added++;
      this.#remember("remote session", id, true);
    }
  }

  /** The media package reads these two files under the names they always had. */
  #importArtwork() {
    const count = this.#count("artwork choices", this.#from.artwork.size);
    const file = join(this.#target, "artwork.json");
    let here: Record<string, JsonObject> = {};
    if (existsSync(file)) {
      try {
        here = JSON.parse(readFileSync(file, "utf8")) as Record<string, JsonObject>;
      } catch {
        throw new ImportError(`${file} is damaged. Nothing was imported.`);
      }
    }
    const merged = new Map(Object.entries(here));
    for (const [title, there] of this.#from.artwork) {
      const base = this.#base<JsonObject>("artwork", title);
      const mine = merged.get(title);
      if (mine) {
        const next = merge(base ?? {}, mine, there);
        if (!same(next, mine)) count.updated++;
        merged.set(title, next);
      } else if (!base || !same(base, there)) {
        merged.set(title, there);
        count.added++;
      }
      this.#remember("artwork", title, there);
    }
    if (count.added || count.updated) replaceFile(file, JSON.stringify(Object.fromEntries(merged)));
    const links = join(this.#target, "links.json");
    if (this.#from.links && !existsSync(links)) replaceFile(links, this.#from.links);
  }
}

function plain({ account, ...rest }: Profile): Profile {
  return account ? { ...rest, account } : { ...rest };
}

export function replaceFile(file: string, content: string | Uint8Array) {
  writeFileSync(`${file}.tmp`, content, { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}
