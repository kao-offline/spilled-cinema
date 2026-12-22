/**
 * One SQLite file holds everything core stores. Every value is read from
 * SQLite when needed (a few microseconds each), so there is no second copy in
 * memory that could go stale or write old data back over new data.
 */
import { chmodSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";

/** Append only: a shipped step never changes, a new one is added after it. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE node_settings (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL);
  -- The lowest id signs new sessions; every key verifies, so sessions from an
  -- imported server stay valid.
  CREATE TABLE session_keys (id INTEGER PRIMARY KEY AUTOINCREMENT, key BLOB NOT NULL UNIQUE);
  CREATE TABLE accounts (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    login TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
    password TEXT,
    disabled INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    sessions_after INTEGER NOT NULL DEFAULT 0,
    legacy_id TEXT
  );
  CREATE INDEX accounts_login ON accounts (login);
  CREATE TABLE passkeys (
    id TEXT PRIMARY KEY,
    account TEXT NOT NULL,
    x TEXT NOT NULL,
    y TEXT NOT NULL,
    counter INTEGER NOT NULL,
    label TEXT NOT NULL,
    created INTEGER NOT NULL
  );
  CREATE INDEX passkeys_account ON passkeys (account);
  CREATE TABLE profiles (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    account TEXT,
    -- Grows with every change to the profile's progress or list.
    version INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX profiles_account ON profiles (account);
  CREATE TABLE progress (
    profile TEXT NOT NULL,
    key TEXT NOT NULL,
    at INTEGER NOT NULL,
    entry TEXT NOT NULL,
    PRIMARY KEY (profile, key)
  ) WITHOUT ROWID;
  -- Finds the oldest entries of a full profile without reading them all.
  CREATE INDEX progress_age ON progress (profile, at);
  CREATE TABLE lists (profile TEXT PRIMARY KEY, items TEXT NOT NULL);
  `,
  `
  -- This server's own signing key, as a JWK. It proves the network name.
  CREATE TABLE node_identity (id INTEGER PRIMARY KEY CHECK (id = 1), jwk TEXT NOT NULL);
  CREATE TABLE peers (
    network TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    mode TEXT NOT NULL,
    capabilities TEXT NOT NULL,
    -- Null for servers that don't sign their announcements.
    key TEXT,
    seen_at INTEGER NOT NULL
  );
  -- Browsers of ours that are signed in on another server.
  CREATE TABLE remote_sessions (
    id TEXT PRIMARY KEY,
    network TEXT NOT NULL,
    url TEXT NOT NULL,
    key TEXT,
    cookie TEXT NOT NULL,
    used_at INTEGER NOT NULL
  );
  `,
  `
  -- What an imported server had at the last import. Importing again compares
  -- against this to tell which side changed something since.
  CREATE TABLE import_base (
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (kind, id)
  ) WITHOUT ROWID;
  `,
];

export class Db {
  readonly sql: DatabaseSync;
  #statements = new Map<string, StatementSync>();
  #depth = 0;

  /** `file` may be `:memory:`. */
  constructor(file: string) {
    const memory = file === ":memory:";
    if (!memory) mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    this.sql = new DatabaseSync(file);
    try {
      this.sql.exec(`
        PRAGMA busy_timeout = 5000;
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA cache_size = -8000;
      `);
      // It holds session keys and password hashes.
      if (!memory && process.platform !== "win32") chmodSync(file, 0o600);
      this.#migrate();
    } catch (error) {
      this.sql.close();
      throw error;
    }
  }

  #migrate() {
    this.tx(() => {
      const { user_version } = this.get<{ user_version: number }>("PRAGMA user_version")!;
      if (user_version > MIGRATIONS.length) {
        throw new Error("This database was written by a newer version of Spilled Cinema.");
      }
      for (const step of MIGRATIONS.slice(user_version)) this.sql.exec(step);
      this.sql.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
    });
  }

  #prepare(sql: string): StatementSync {
    let statement = this.#statements.get(sql);
    if (!statement) {
      statement = this.sql.prepare(sql);
      this.#statements.set(sql, statement);
    }
    return statement;
  }

  get<T>(sql: string, ...values: SQLInputValue[]): T | undefined {
    return this.#prepare(sql).get(...values) as T | undefined;
  }

  all<T>(sql: string, ...values: SQLInputValue[]): T[] {
    return this.#prepare(sql).all(...values) as T[];
  }

  /** Returns the number of rows changed. */
  run(sql: string, ...values: SQLInputValue[]): number {
    return Number(this.#prepare(sql).run(...values).changes);
  }

  /** Everything in `work` happens, or none of it does. */
  tx<T>(work: () => T): T {
    if (this.#depth > 0) return work();
    this.sql.exec("BEGIN IMMEDIATE");
    this.#depth++;
    try {
      const result = work();
      this.sql.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.sql.isTransaction) this.sql.exec("ROLLBACK");
      throw error;
    } finally {
      this.#depth--;
    }
  }

  /**
   * A transaction that is on disk before it returns. For rare, important
   * writes such as passwords; progress uses `tx`, which survives a crash of
   * the server but may lose the last moments in a power cut.
   */
  durable<T>(work: () => T): T {
    this.sql.exec("PRAGMA synchronous = FULL");
    try {
      return this.tx(work);
    } finally {
      this.sql.exec("PRAGMA synchronous = NORMAL");
    }
  }

  close() {
    this.#statements.clear();
    if (this.sql.isOpen) this.sql.close();
  }
}
