/** Writes everything back in the Rust server's format, for switching back. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Accounts } from "./accounts.ts";
import { Db } from "./db.ts";
import type { Credential } from "./passkey.ts";
import { type Profile, readList } from "./profiles.ts";
import { Settings } from "./settings.ts";
import { ImportError } from "./snapshot.ts";
import type { JsonObject } from "./types.ts";

export function exportTo(source: string, folder: string): Record<string, number> {
  if (!existsSync(join(source, "core.db"))) throw new ImportError(`There is no core.db in ${source}.`);
  if (existsSync(folder) && readdirSync(folder).length) throw new ImportError(`${folder} is not empty. Choose a new folder; nothing was written.`);
  const db = new Db(join(source, "core.db"));
  try {
    // One moment in time, also while the server is running.
    return db.tx(() => write(db, source, folder));
  } finally {
    db.close();
  }
}

function write(db: Db, source: string, folder: string): Record<string, number> {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const save = (name: string, content: unknown) =>
    writeFileSync(join(folder, name), content instanceof Uint8Array ? content : JSON.stringify(content), { mode: 0o600 });

  const accounts = new Accounts(db).all();
  save("accounts.json", {
    accounts: accounts.map(({ password, legacyId, ...account }) => ({
      ...account,
      ...(password === null ? {} : { password }),
      ...(legacyId === null ? {} : { legacyId }),
    })),
  });
  // The key that signs, so sessions made here stay valid there.
  save("session.key", db.get<{ key: Uint8Array }>("SELECT key FROM session_keys ORDER BY id LIMIT 1")!.key);
  save("node.json", new Settings(db, {}).get());

  const profiles = db.all<Profile>("SELECT id, name, color, account FROM profiles ORDER BY seq");
  const progress: Record<string, JsonObject> = {};
  const list: Record<string, JsonObject[]> = {};
  let entries = 0;
  let titles = 0;
  for (const { id } of profiles) {
    const rows = db.all<{ key: string; entry: string }>("SELECT key, entry FROM progress WHERE profile = ?", id);
    progress[id] = Object.fromEntries(rows.map((row) => [row.key, JSON.parse(row.entry) as JsonObject]));
    list[id] = readList(db, id);
    entries += rows.length;
    titles += list[id].length;
  }
  save("profiles.json", { profiles: profiles.map(({ account, ...p }) => (account ? { ...p, account } : p)), progress, list });

  const passkeys = db.all<Credential>("SELECT id, account, x, y, counter, label, created FROM passkeys");
  save("passkeys.json", passkeys);
  const peers = db.all<Record<string, string | number>>("SELECT network, name, url, mode, capabilities, seen_at FROM peers");
  save("peers.json", peers.map(({ seen_at, capabilities, ...peer }) => ({ ...peer, capabilities: JSON.parse(String(capabilities)), seenAt: seen_at })));
  const sessions = db.all<{ id: string; network: string; url: string; cookie: string }>("SELECT id, network, url, cookie FROM remote_sessions");
  save("remote-sessions.json", Object.fromEntries(sessions.map(({ id, ...session }) => [id, session])));
  for (const name of ["artwork.json", "links.json"]) {
    if (existsSync(join(source, name))) save(name, readFileSync(join(source, name)));
  }
  return { accounts: accounts.length, passkeys: passkeys.length, profiles: profiles.length, "saved titles": titles, "watch progress": entries };
}
