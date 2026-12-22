/** Accounts and the signed session cookie. */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Db } from "./db.ts";
import { cookieValues, setCookie } from "./http.ts";
import { hashPassword, type Secret } from "./password.ts";
import type { JsonObject, Role, Viewer } from "./types.ts";

export const SESSION_COOKIE = "spilled_session";
const SESSION_SECONDS = 365 * 86400;

export type Account = {
  id: string;
  login: string;
  displayName: string;
  role: Role;
  password: Secret | null;
  disabled: boolean;
  /** Seconds since 1970, like `sessionsAfter`. */
  createdAt: number;
  /** Sessions issued before this are no longer valid. */
  sessionsAfter: number;
  /** An id from the first version, which still works as a login. */
  legacyId: string | null;
};

type Row = {
  id: string;
  login: string;
  display_name: string;
  role: Role;
  password: string | null;
  disabled: number;
  created_at: number;
  sessions_after: number;
  legacy_id: string | null;
};

const fromRow = (row: Row): Account => ({
  id: row.id,
  login: row.login,
  displayName: row.display_name,
  role: row.role,
  password: row.password === null ? null : (JSON.parse(row.password) as Secret),
  disabled: row.disabled === 1,
  createdAt: row.created_at,
  sessionsAfter: row.sessions_after,
  legacyId: row.legacy_id,
});

const toRow = (a: Account) =>
  [
    a.login,
    a.displayName,
    a.role,
    a.password === null ? null : JSON.stringify(a.password),
    a.disabled ? 1 : 0,
    a.createdAt,
    a.sessionsAfter,
    a.legacyId,
    a.id,
  ] as const;

export const seconds = () => Math.floor(Date.now() / 1000);

/** What the browser may know about an account. */
export function publicAccount(a: Account): JsonObject {
  return {
    id: a.id,
    login: a.login,
    displayName: a.displayName,
    role: a.role,
    disabled: a.disabled,
    hasPassword: a.password !== null,
    createdAt: a.createdAt,
  };
}

export function validLogin(login: string): boolean {
  return /^[\p{Alphabetic}\p{N}._-]{2,40}$/u.test(login);
}

export class Accounts {
  readonly db: Db;

  constructor(db: Db) {
    this.db = db;
    db.tx(() => {
      if (!db.get("SELECT 1 FROM session_keys")) {
        db.run("INSERT INTO session_keys (key) VALUES (?)", randomBytes(32));
      }
    });
  }

  any(): boolean {
    return this.db.get("SELECT 1 FROM accounts LIMIT 1") !== undefined;
  }

  all(): Account[] {
    return this.db.all<Row>("SELECT * FROM accounts ORDER BY seq").map(fromRow);
  }

  byId(id: string): Account | undefined {
    const row = this.db.get<Row>("SELECT * FROM accounts WHERE id = ?", id);
    return row && fromRow(row);
  }

  /** By login, or by the id the first version gave the account. */
  byLogin(typed: string): Account | undefined {
    const wanted = typed.trim();
    const row =
      this.db.get<Row>("SELECT * FROM accounts WHERE login = ? ORDER BY seq", wanted.toLowerCase()) ??
      this.db.get<Row>("SELECT * FROM accounts WHERE legacy_id = ? ORDER BY seq", wanted);
    return row && fromRow(row);
  }

  insert(account: Account) {
    this.db.run(
      `INSERT INTO accounts (login, display_name, role, password, disabled, created_at, sessions_after, legacy_id, id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ...toRow(account),
    );
  }

  update(account: Account) {
    this.db.run(
      `UPDATE accounts SET login = ?, display_name = ?, role = ?, password = ?, disabled = ?, created_at = ?,
       sessions_after = ?, legacy_id = ? WHERE id = ?`,
      ...toRow(account),
    );
  }

  remove(id: string) {
    this.db.run("DELETE FROM accounts WHERE id = ?", id);
  }

  /** Null when `allowed` says no, for example because the login is taken. */
  async create(
    input: { login: string; password: string; displayName?: string | undefined; role: Role },
    allowed: () => boolean,
  ): Promise<Account | null> {
    const account: Account = {
      id: `acct_${randomBytes(12).toString("base64url")}`,
      login: input.login,
      displayName: input.displayName?.trim() || input.login,
      role: input.role,
      password: await hashPassword(input.password),
      disabled: false,
      createdAt: seconds(),
      sessionsAfter: 0,
      legacyId: null,
    };
    // Asked in the same step as the write: hashing takes a while.
    return this.db.durable(() => {
      if (!allowed()) return null;
      this.insert(account);
      return account;
    });
  }

  // ----------------------------------------------------------- sessions

  /** `<account>.<issued>.<signature>`, the format the Rust server signs. */
  token(account: Account): string {
    const { key } = this.db.get<{ key: Uint8Array }>("SELECT key FROM session_keys ORDER BY id LIMIT 1")!;
    const payload = `${account.id}.${seconds()}`;
    return `${payload}.${sign(key, payload).toString("base64url")}`;
  }

  cookie(request: Request, account: Account): [string, string] {
    return setCookie(request, SESSION_COOKIE, this.token(account), SESSION_SECONDS);
  }

  viewer(request: Request): Viewer {
    // A site on a shared parent domain can add its own cookie with the same
    // name, so the first one that verifies counts.
    for (const token of cookieValues(request.headers, SESSION_COOKIE)) {
      const viewer = this.#verify(token);
      if (viewer) return viewer;
    }
    return null;
  }

  #verify(token: string): Viewer {
    const middle = token.indexOf(".");
    const end = token.lastIndexOf(".");
    if (middle <= 0 || end <= middle) return null;
    const given = Buffer.from(token.slice(end + 1), "base64url");
    if (given.length !== 32) return null;
    const payload = token.slice(0, end);
    const keys = this.db.all<{ key: Uint8Array }>("SELECT key FROM session_keys ORDER BY id");
    if (!keys.some(({ key }) => timingSafeEqual(sign(key, payload), given))) return null;
    const issued = token.slice(middle + 1, end);
    if (!/^\d{1,12}$/.test(issued) || seconds() - Number(issued) > SESSION_SECONDS) return null;
    const account = this.db.get<{ id: string; role: Role }>(
      "SELECT id, role FROM accounts WHERE id = ? AND disabled = 0 AND sessions_after <= ?",
      token.slice(0, middle),
      Number(issued),
    );
    return account ? { accountId: account.id, role: account.role } : null;
  }
}

function sign(key: Uint8Array, payload: string): Buffer {
  return createHmac("sha256", key).update(payload).digest();
}
