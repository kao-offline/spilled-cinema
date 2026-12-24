import type { Fetcher, OutboundOptions } from "./outbound.ts";
import type { TmdbOptions } from "./tmdb.ts";

export type MediaOptions = {
  /** Folder for the cache and `artwork.json`; the same one `spilled/core` uses. */
  dataPath: string;
  /** Your own videos. */
  mediaRoot?: string | undefined;
  /** Videos saved by earlier versions. */
  vaultPath?: string | undefined;
  /** The default legacy vault may be absent on a fresh install. */
  allowMissingVault?: boolean | undefined;
  indexIntervalMs?: number | undefined;
  /** Maximum wait for the first library scan when a request needs it. */
  indexWaitMs?: number | undefined;
  /** Largest size of the cache of TMDB answers and pictures. */
  cacheBytes?: number | undefined;
  tmdb?: TmdbOptions | undefined;
  /** More hosts that `/api/image` may load from. */
  imageHosts?: string[] | undefined;
  /**
   * Whether visitors without an account find your files in search, rows and
   * title pages. Wire it to the server's `library` capability. Off by default.
   */
  guestsSeeLibrary?: (() => boolean) | undefined;
  outbound?: OutboundOptions | undefined;
  /** Replaces the network in tests. */
  fetch?: Fetcher | undefined;
};

/** The same variables as the Rust server. */
export function optionsFromEnv(env: Record<string, string | undefined> = process.env): MediaOptions {
  const seconds = Number(env.SPILLED_INDEX_INTERVAL_SECS || 60);
  if (!(seconds >= 1)) throw new Error("SPILLED_INDEX_INTERVAL_SECS must be at least one second.");
  const megabytes = Number(env.SPILLED_MEDIA_CACHE_MB || 256);
  if (!(megabytes >= 1)) throw new Error("SPILLED_MEDIA_CACHE_MB must be at least 1.");
  return {
    dataPath: env.SPILLED_DATA_PATH || "data",
    mediaRoot: env.SPILLED_MEDIA_ROOT || undefined,
    vaultPath: env.SPILLED_VAULT_PATH || "downloads",
    allowMissingVault: !env.SPILLED_VAULT_PATH,
    indexIntervalMs: seconds * 1000,
    cacheBytes: megabytes * 1024 * 1024,
    tmdb: {
      token: env.TMDB_API_READ_TOKEN?.trim() || undefined,
      key: env.TMDB_API_KEY?.trim() || undefined,
      fanartKey: env.FANART_API_KEY?.trim() || undefined,
    },
    imageHosts: (env.SPILLED_IMAGE_HOSTS ?? "")
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean),
    outbound: { systemDns: env.SPILLED_DNS === "system" },
  };
}
