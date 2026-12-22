/** Settings from the environment, under the same names the Rust server uses. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { OutboundOptions } from "./outbound.ts";
import type { Relink } from "./profiles.ts";
import type { NodeSettings } from "./settings.ts";
import type { TunnelOptions } from "./tunnel.ts";

export type CoreOptions = {
  /** Folder for `core.db`. */
  dataPath: string;
  /** Used once, when the folder is new. Afterwards the owner's settings count. */
  settings?: Partial<NodeSettings>;
  /** Creates an owner called "admin" when there is no account yet. */
  adminPassword?: string | undefined;
  /** Keeps a member account for the service that checks this server. */
  verifier?: { login: string; password: string } | undefined;
  /** Links saved titles to the sites that have them. The media package provides it. */
  relink?: Relink | undefined;
  /** Health address of the infrared receiver service. */
  receiver?: { url: string; port: number } | undefined;
  /** The server that keeps the list of servers. Without it this one stays out of the network. */
  hub?: string | undefined;
  tunnel?: TunnelOptions | undefined;
  outbound?: OutboundOptions | undefined;
};

type Env = Record<string, string | undefined>;

export function optionsFromEnv(env: Env = process.env): CoreOptions {
  const settings: Partial<NodeSettings> = { mode: env.SPILLED_NODE_MODE === "public" ? "public" : "private" };
  if (env.SPILLED_NODE_NAME) settings.name = env.SPILLED_NODE_NAME;
  if (env.SPILLED_PUBLIC_URL) settings.publicUrl = env.SPILLED_PUBLIC_URL;
  if (env.SPILLED_NETWORK_NAME) settings.network = env.SPILLED_NETWORK_NAME;
  const port = Number(env.SPILLED_REMOTE_RECEIVER_PORT) || 8765;
  return {
    receiver: { url: env.SPILLED_REMOTE_RECEIVER_URL || `http://127.0.0.1:${port}/health`, port },
    hub: env.SPILLED_HUB || undefined,
    tunnel: env.SPILLED_TUNNEL ? { kind: env.SPILLED_TUNNEL, binary: env.SPILLED_CLOUDFLARED } : undefined,
    outbound: { allowPrivate: env.SPILLED_ALLOW_PRIVATE_PROXY === "1", systemDns: env.SPILLED_DNS === "system" },
    dataPath: env.SPILLED_DATA_PATH || "data",
    settings,
    adminPassword: env.SPILLED_PASSWORD || undefined,
    verifier:
      env.SPILLED_VERIFY_LOGIN && env.SPILLED_VERIFY_PASSWORD
        ? { login: env.SPILLED_VERIFY_LOGIN, password: env.SPILLED_VERIFY_PASSWORD }
        : undefined,
  };
}

/**
 * Loads `KEY=value` lines from `SPILLED_ENV_FILE`, else from `.env.local` and
 * `.env` in the working directory. Variables that are already set win.
 */
export function loadEnvFiles(env: Env = process.env, folder = process.cwd()) {
  const files = env.SPILLED_ENV_FILE ? [env.SPILLED_ENV_FILE] : [join(folder, ".env.local"), join(folder, ".env")];
  for (const file of files) {
    let content: string;
    try {
      content = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const raw of content.split("\n")) {
      const line = raw.trim().replace(/^export /, "");
      const at = line.indexOf("=");
      if (!line || line.startsWith("#") || at < 1) continue;
      const key = line.slice(0, at).trim();
      env[key] ??= line.slice(at + 1).trim().replace(/^"+|"+$/g, "").replace(/^'+|'+$/g, "");
    }
  }
}
