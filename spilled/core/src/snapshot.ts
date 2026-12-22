/** Reads the Rust server's data folder. Nothing in the folder is changed. */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Account } from "./accounts.ts";
import { isObject } from "./http.ts";
import type { Credential } from "./passkey.ts";
import { isSecret } from "./password.ts";
import type { Profile } from "./profiles.ts";
import { DEFAULT_CAPABILITIES, type NodeSettings, slug } from "./settings.ts";
import type { JsonObject } from "./types.ts";

/** Everything one server has stored, whichever version it was. */
export type Snapshot = {
  sessionKey: Buffer | null;
  settings: NodeSettings | null;
  accounts: Account[];
  profiles: Profile[];
  progress: Map<string, [key: string, entry: JsonObject][]>;
  lists: Map<string, JsonObject[]>;
  passkeys: Credential[];
  peers: JsonObject[];
  remoteSessions: Map<string, { network: string; url: string; cookie: string }>;
  /** Chosen posters and logos by `provider/kind/slug`. */
  artwork: Map<string, JsonObject>;
  /** Which sites have which title. It can be worked out again. */
  links: string | null;
  /** When the source last changed (ms). No progress in it can be newer. */
  time: number;
  /** Things worth telling the person who runs the import. */
  notes: string[];
};

export class ImportError extends Error {}

export function emptySnapshot(): Snapshot {
  return {
    sessionKey: null,
    settings: null,
    accounts: [],
    profiles: [],
    progress: new Map(),
    lists: new Map(),
    passkeys: [],
    peers: [],
    remoteSessions: new Map(),
    artwork: new Map(),
    links: null,
    time: Date.now(),
    notes: [],
  };
}

export function readSource(file: string): Buffer | null {
  try {
    return readFileSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new ImportError(`Could not read ${file}: ${(error as Error).message}`);
  }
}

const integer = (value: unknown, otherwise = 0) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : otherwise;
const optional = (value: unknown) => (typeof value === "string" && value ? value : null);

export function readRustFolder(folder: string): Snapshot {
  const out = emptySnapshot();
  /**
   * A file that is there but unreadable stops everything: counting it as
   * empty would look like a successful import with people missing.
   */
  const read = (name: string, check: (value: unknown) => boolean): any => {
    const bytes = readSource(join(folder, name));
    if (!bytes) {
      out.notes.push(`${name} is not in the folder.`);
      return null;
    }
    let value: unknown;
    try {
      value = JSON.parse(bytes.toString("utf8"));
    } catch {
      throw new ImportError(`${name} is damaged, or was being written just now. Try again; nothing was imported.`);
    }
    if (!check(value)) throw new ImportError(`${name} doesn't look like the Rust server's file. Nothing was imported.`);
    return value;
  };
  const listOf = (value: unknown, ...fields: string[]) =>
    Array.isArray(value) && value.every((v) => isObject(v) && fields.every((f) => typeof v[f] === "string"));

  const store = read("accounts.json", (v) => isObject(v) && listOf(v.accounts, "id", "login"));
  if (!store) throw new ImportError(`There is no accounts.json in ${folder}. Is it the server's data folder?`);
  out.accounts = (store.accounts as any[]).map((a) => {
    if (a.password != null && !isSecret(a.password)) throw new ImportError(`accounts.json: the password of "${a.login}" can't be read. Nothing was imported.`);
    return {
      id: a.id,
      login: a.login.trim().toLowerCase(),
      displayName: optional(a.displayName) ?? a.login,
      role: a.role === "owner" ? "owner" : "member",
      password: a.password ?? null,
      disabled: a.disabled === true,
      createdAt: integer(a.createdAt),
      sessionsAfter: integer(a.sessionsAfter),
      legacyId: optional(a.legacyId),
    };
  });

  const key = readSource(join(folder, "session.key"));
  if (!key) out.notes.push("session.key is not in the folder, so everyone has to sign in again.");
  else if (key.length !== 32) throw new ImportError("session.key is damaged. Nothing was imported.");
  out.sessionKey = key;

  const node = read("node.json", (v) => isObject(v) && typeof v.name === "string");
  if (node) {
    const flag = (name: keyof typeof DEFAULT_CAPABILITIES) =>
      typeof node.capabilities?.[name] === "boolean" ? node.capabilities[name] : DEFAULT_CAPABILITIES[name];
    out.settings = {
      name: node.name,
      mode: node.mode === "public" ? "public" : "private",
      capabilities: { search: flag("search"), stream: flag("stream"), library: flag("library"), relay: flag("relay") },
    };
    const url = optional(node.publicUrl)?.trim().replace(/\/+$/, "");
    if (url) out.settings.publicUrl = url;
    const network = slug(optional(node.network) ?? "");
    if (network) out.settings.network = network;
  }

  const data = read("profiles.json", (v) => isObject(v) && listOf(v.profiles ?? [], "id", "name"));
  if (data) {
    out.time = Math.floor(statSync(join(folder, "profiles.json")).mtimeMs);
    out.profiles = (data.profiles ?? []).map((p: any) => ({
      id: p.id,
      name: p.name,
      color: optional(p.color) ?? "#d9f680",
      ...(optional(p.account) ? { account: p.account } : {}),
    }));
    for (const [id, entries] of Object.entries(data.progress ?? {})) {
      if (!isObject(entries)) throw new ImportError("profiles.json: the progress can't be read. Nothing was imported.");
      out.progress.set(id, Object.entries(entries).filter((e): e is [string, JsonObject] => isObject(e[1])));
    }
    for (const [id, items] of Object.entries(data.list ?? {})) {
      if (!Array.isArray(items)) throw new ImportError("profiles.json: a saved list can't be read. Nothing was imported.");
      out.lists.set(id, items.filter(isObject));
    }
  }

  out.passkeys = ((read("passkeys.json", (v) => listOf(v, "id", "account", "x", "y")) ?? []) as any[]).map((c) => ({
    id: c.id,
    account: c.account,
    x: c.x,
    y: c.y,
    counter: integer(c.counter),
    label: optional(c.label) ?? "Passkey",
    created: integer(c.created),
  }));
  out.peers = read("peers.json", (v) => listOf(v, "network", "name", "url")) ?? [];
  const remote = read("remote-sessions.json", (v) => isObject(v) && listOf(Object.values(v), "network", "url", "cookie"));
  out.remoteSessions = new Map(Object.entries(remote ?? {}));
  out.artwork = new Map(Object.entries(read("artwork.json", (v) => isObject(v) && Object.values(v).every(isObject)) ?? {}));
  const links = read("links.json", isObject);
  out.links = links && JSON.stringify(links);
  return out;
}
