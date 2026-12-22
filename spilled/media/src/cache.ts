/**
 * Answers from TMDB and pictures, kept in SQLite so they survive a restart and
 * limited in size. A stale answer is served at once and refreshed behind it;
 * the same request made twice at once goes out once.
 */
import { rmSync } from "node:fs";
import { DatabaseSync, type StatementSync } from "node:sqlite";

const DAY = 24 * 3600 * 1000;
/** Older than this, an answer is fetched again before it is used. */
const MAX_STALE = 60 * DAY;
const RETRY_MS = 60_000;

type Row = { body: Uint8Array; type: string; stored: number; used: number };
export type Blob = { body: Uint8Array; type: string };

/** One piece of work that several callers wait for. It stops when the last one leaves. */
export class Flights {
  #running = new Map<string, { promise: Promise<unknown>; stop: AbortController; waiting: number }>();

  run<T>(key: string, work: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    let flight = this.#running.get(key);
    if (!flight) {
      const stop = new AbortController();
      const promise = work(stop.signal).finally(() => {
        if (this.#running.get(key) === started) this.#running.delete(key);
      });
      const started = { promise, stop, waiting: 0 };
      promise.catch(() => {});
      this.#running.set(key, started);
      flight = started;
    }
    const joined = flight;
    joined.waiting++;
    const promise = joined.promise as Promise<T>;
    // Without a signal the caller stays to the end, so the work does too.
    if (!signal) return promise;
    return new Promise<T>((resolve, reject) => {
      const leave = () => {
        if (--joined.waiting === 0) {
          if (this.#running.get(key) === joined) this.#running.delete(key);
          joined.stop.abort(signal.reason);
        }
        reject(signal.reason);
      };
      signal.addEventListener("abort", leave, { once: true });
      promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", leave));
    });
  }
}

export class Cache {
  readonly #db: DatabaseSync;
  readonly #maxBytes: number;
  readonly #get: StatementSync;
  readonly #put: StatementSync;
  readonly #touch: StatementSync;
  readonly #flights = new Flights();
  /** Parsed answers, least recently used first. */
  readonly #memory = new Map<string, { value: unknown; stored: number }>();
  readonly #retryAt = new Map<string, number>();
  #bytes: number;
  #closed = false;

  constructor(file: string, maxBytes = 256 * 1024 * 1024) {
    this.#maxBytes = maxBytes;
    this.#db = open(file);
    this.#get = this.#db.prepare("SELECT body, type, stored, used FROM entries WHERE key = ?");
    this.#put = this.#db.prepare("INSERT OR REPLACE INTO entries (key, body, type, size, stored, used) VALUES (?, ?, ?, ?, ?, ?)");
    this.#touch = this.#db.prepare("UPDATE entries SET used = ? WHERE key = ?");
    this.#bytes = this.#total();
  }

  get bytes(): number {
    return this.#bytes;
  }

  /**
   * The answer for `key`, from `load` when there is none. After `fresh`
   * milliseconds the old answer is still given and `load` runs behind it.
   */
  async json<T>(key: string, fresh: number, load: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    const hit = this.peek<T>(key);
    const age = hit ? Date.now() - hit.stored : Infinity;
    const work = async (stop: AbortSignal) => {
      const value = await load(stop);
      this.#store(key, value);
      return value;
    };
    if (hit && age < MAX_STALE) {
      if (age >= fresh && (this.#retryAt.get(key) ?? 0) < Date.now()) {
        this.#flights.run(key, work).catch(() => {
          if (this.#retryAt.size > 1000) this.#retryAt.clear();
          this.#retryAt.set(key, Date.now() + RETRY_MS);
        });
      }
      return hit.value;
    }
    return this.#flights.run(key, work, signal);
  }

  /** What is stored, without asking anyone. */
  peek<T>(key: string): { value: T; stored: number } | undefined {
    let hit = this.#memory.get(key);
    if (hit) {
      this.#memory.delete(key);
    } else {
      const row = this.#row(key);
      if (!row) return undefined;
      hit = { value: JSON.parse(Buffer.from(row.body).toString("utf8")), stored: row.stored };
    }
    this.#remember(key, hit);
    return hit as { value: T; stored: number };
  }

  /** A file. Pictures on TMDB never change, so there is nothing to refresh. */
  async blob(key: string, load: (signal: AbortSignal) => Promise<Blob>, signal?: AbortSignal): Promise<Blob> {
    const row = this.#row(key);
    if (row) return row;
    return this.#flights.run(key, async (stop) => {
      const blob = await load(stop);
      this.#write(key, blob.body, blob.type);
      return blob;
    }, signal);
  }

  close() {
    if (this.#closed) return;
    this.#closed = true;
    this.#db.close();
  }

  #store(key: string, value: unknown) {
    this.#memory.delete(key);
    this.#remember(key, { value, stored: Date.now() });
    this.#write(key, Buffer.from(JSON.stringify(value)), "application/json");
  }

  #remember(key: string, hit: { value: unknown; stored: number }) {
    this.#memory.set(key, hit);
    if (this.#memory.size > 1500) this.#memory.delete(this.#memory.keys().next().value!);
  }

  #row(key: string): Row | undefined {
    if (this.#closed) return undefined;
    const row = this.#get.get(key) as Row | undefined;
    // Once a day is exact enough to know what is still wanted.
    if (row && Date.now() - row.used > DAY) this.#touch.run(Date.now(), key);
    return row;
  }

  #write(key: string, body: Uint8Array, type: string) {
    if (this.#closed || body.byteLength > this.#maxBytes / 8) return;
    try {
      const old = this.#db.prepare("SELECT size FROM entries WHERE key = ?").get(key) as { size: number } | undefined;
      const now = Date.now();
      this.#put.run(key, body, type, body.byteLength, now, now);
      this.#bytes += body.byteLength - (old?.size ?? 0);
      if (this.#bytes > this.#maxBytes) this.#shrink();
    } catch (error) {
      // A full disk must not stop anyone from getting an answer.
      console.error("Could not save to the media cache:", error);
    }
  }

  /** Drops what was used longest ago until a fifth is free again. */
  #shrink() {
    this.#db
      .prepare(
        `DELETE FROM entries WHERE key IN (
           SELECT key FROM (SELECT key, sum(size) OVER (ORDER BY used DESC, stored DESC, key) AS running FROM entries)
           WHERE running > ?)`,
      )
      .run(Math.floor(this.#maxBytes * 0.8));
    this.#bytes = this.#total();
  }

  #total(): number {
    return (this.#db.prepare("SELECT coalesce(sum(size), 0) AS total FROM entries").get() as { total: number }).total;
  }
}

function open(file: string): DatabaseSync {
  const start = () => {
    const db = new DatabaseSync(file);
    try {
      db.exec(`
        PRAGMA busy_timeout = 2000;
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        CREATE TABLE IF NOT EXISTS entries (
          key TEXT PRIMARY KEY, body BLOB NOT NULL, type TEXT NOT NULL,
          size INTEGER NOT NULL, stored INTEGER NOT NULL, used INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS entries_used ON entries (used, size);
      `);
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  };
  try {
    return start();
  } catch (error) {
    const code = (error as { errcode?: number }).errcode;
    // SQLITE_CORRUPT and SQLITE_NOTADB: everything in here can be fetched again.
    if (code !== 11 && code !== 26) throw error;
    for (const suffix of ["", "-wal", "-shm"]) rmSync(file + suffix, { force: true });
    return start();
  }
}
