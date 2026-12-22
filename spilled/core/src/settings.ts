/** The node's own settings: its name, whether guests are let in, and to what. */
import type { Db } from "./db.ts";
import { HttpError, isObject, optionalText, text } from "./http.ts";
import type { JsonObject } from "./types.ts";

export type Capabilities = { search: boolean; stream: boolean; library: boolean; relay: boolean };
export type NodeSettings = {
  name: string;
  mode: "private" | "public";
  capabilities: Capabilities;
  publicUrl?: string;
  /** The name after the dot in `username.servername` (default: the name, slugged). */
  network?: string;
};

export const DEFAULT_CAPABILITIES: Capabilities = { search: true, stream: true, library: false, relay: true };

/** `movie-night` from "Movie Night!". */
export function slug(name: string): string {
  let out = "";
  for (const c of name.trim().toLowerCase()) {
    if (/[a-z0-9]/.test(c)) out += c;
    else if (out && !out.endsWith("-")) out += "-";
  }
  return out.replace(/-+$/, "").slice(0, 63);
}

export function networkName(settings: NodeSettings): string {
  return settings.network || slug(settings.name);
}

export function parseCapabilities(value: unknown): Capabilities {
  if (value === undefined) return { ...DEFAULT_CAPABILITIES };
  if (!isObject(value)) throw new HttpError(422, '"capabilities" must be an object.');
  const flag = (name: keyof Capabilities) => {
    if (typeof value[name] !== "boolean") throw new HttpError(422, `"capabilities.${name}" must be true or false.`);
    return value[name];
  };
  return { search: flag("search"), stream: flag("stream"), library: flag("library"), relay: flag("relay") };
}

export function parseSettings(input: JsonObject): NodeSettings {
  const mode = text(input, "mode");
  if (mode !== "public" && mode !== "private") throw new HttpError(400, "Mode must be public or private.");
  const name = Array.from(text(input, "name").trim()).slice(0, 60).join("");
  if (!name) throw new HttpError(400, "Give the node a name.");
  const settings: NodeSettings = { name, mode, capabilities: parseCapabilities(input.capabilities) };
  const publicUrl = optionalText(input, "publicUrl")?.trim();
  if (publicUrl) {
    if (!/^https?:\/\//.test(publicUrl) || !URL.canParse(publicUrl)) {
      throw new HttpError(400, "The public URL must start with http:// or https://.");
    }
    settings.publicUrl = publicUrl.replace(/\/+$/, "");
  }
  // Slugged, because signing in as username.servername compares slugs.
  const network = slug(optionalText(input, "network") ?? "");
  if (network) settings.network = network;
  return settings;
}

export class Settings {
  #db: Db;
  constructor(db: Db, defaults: Partial<NodeSettings>) {
    this.#db = db;
    db.tx(() => {
      if (db.get("SELECT 1 FROM node_settings")) return;
      const first: NodeSettings = { name: defaults.name || "Spilled Cinema", mode: defaults.mode ?? "private", capabilities: defaults.capabilities ?? { ...DEFAULT_CAPABILITIES } };
      if (defaults.publicUrl) first.publicUrl = defaults.publicUrl.replace(/\/+$/, "");
      const network = slug(defaults.network ?? "");
      if (network) first.network = network;
      this.set(first);
    });
  }

  get(): NodeSettings {
    return JSON.parse(this.#db.get<{ value: string }>("SELECT value FROM node_settings")!.value) as NodeSettings;
  }

  set(settings: NodeSettings) {
    this.#db.run("INSERT INTO node_settings (id, value) VALUES (1, ?) ON CONFLICT DO UPDATE SET value = excluded.value", JSON.stringify(settings));
  }
}
