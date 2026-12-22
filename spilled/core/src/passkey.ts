/**
 * Passkeys (WebAuthn, ES256): added in Settings, used on the sign-in screen.
 * The only attestation accepted is "none": the key is trusted, not the maker
 * of the device.
 */
import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { type Accounts, publicAccount, seconds } from "./accounts.ts";
import { type Cbor, readCbor } from "./cbor.ts";
import type { Db } from "./db.ts";
import {
  failure,
  HttpError,
  isObject,
  json,
  noContent,
  optionalText,
  readObject,
  requestHost,
  type Router,
  text,
} from "./http.ts";
import type { Settings } from "./settings.ts";
import type { RequestContext } from "./types.ts";

export type Credential = {
  id: string;
  account: string;
  x: string;
  y: string;
  counter: number;
  label: string;
  created: number;
};

const CHALLENGE_MS = 300_000;
const MAX_CHALLENGES = 10_000;
const USER_PRESENT = 0x01;
const HAS_CREDENTIAL = 0x40;

/** The site a passkey belongs to: the host the browser sees, without a port. */
function rpId(request: Request): string {
  return requestHost(request).replace(/:\d+$/, "");
}

function originOk(origin: unknown, rp: string): boolean {
  if (typeof origin !== "string" || !URL.canParse(origin)) return false;
  const url = new URL(origin);
  const local = rp === "localhost" || rp === "127.0.0.1";
  // Browsers only offer passkeys on https, and on this computer itself.
  return url.hostname === rp && (url.protocol === "https:" || (local && url.protocol === "http:"));
}

function bytes(value: string): Buffer {
  return Buffer.from(value, "base64url");
}

function sha256(data: Buffer | string): Buffer {
  return createHash("sha256").update(data).digest();
}

/** Checks what the browser signed and returns the challenge in it. */
function readClientData(raw: Buffer, type: string, rp: string): string {
  let data: unknown;
  try {
    data = JSON.parse(raw.toString("utf8"));
  } catch {
    // Refused below.
  }
  if (!isObject(data)) throw new HttpError(400, "Unreadable client data.");
  if (data.type !== type) throw new HttpError(400, "Wrong passkey ceremony.");
  if (!originOk(data.origin, rp)) throw new HttpError(400, "This passkey belongs to another site.");
  if (typeof data.challenge !== "string") throw new HttpError(400, "Missing challenge.");
  return data.challenge;
}

function publicKey(c: { x: string; y: string }) {
  return createPublicKey({ key: { kty: "EC", crv: "P-256", x: c.x, y: c.y }, format: "jwk" });
}

const asMap = (value: Cbor) => (value instanceof Map ? value : new Map<number | string, Cbor>());

/** The new credential inside an attestation object. */
function readAttestation(attestation: Buffer, rp: string) {
  let auth: Cbor | undefined;
  try {
    auth = asMap(readCbor(attestation).value).get("authData");
  } catch {
    throw new HttpError(400, "Unreadable attestation.");
  }
  if (!Buffer.isBuffer(auth)) throw new HttpError(400, "No authenticator data.");
  // 32 bytes site hash, flags, counter (4), device model (16), id length (2).
  const flags = auth.length >= 55 ? auth[32]! : 0;
  if (!(flags & USER_PRESENT) || !(flags & HAS_CREDENTIAL) || !auth.subarray(0, 32).equals(sha256(rp))) {
    throw new HttpError(400, "The passkey was made for another site.");
  }
  const keyAt = 55 + auth.readUInt16BE(53);
  if (keyAt === 55 || keyAt >= auth.length) throw new HttpError(400, "Bad credential.");
  let key: Map<number | string, Cbor>;
  try {
    key = asMap(readCbor(auth, keyAt).value);
  } catch {
    throw new HttpError(400, "Bad public key.");
  }
  const [algorithm, x, y] = [key.get(3), key.get(-2), key.get(-3)];
  if (algorithm !== -7 || !Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) {
    throw new HttpError(400, "Only ES256 passkeys are supported.");
  }
  const credential = {
    id: auth.subarray(55, keyAt).toString("base64url"),
    x: x.toString("base64url"),
    y: y.toString("base64url"),
    counter: auth.readUInt32BE(33),
  };
  try {
    publicKey(credential);
  } catch {
    throw new HttpError(400, "Bad public key.");
  }
  return credential;
}

export class Passkeys {
  #db: Db;
  #accounts: Accounts;
  #settings: Settings;
  /** challenge -> who is adding a passkey (null: signing in). */
  #challenges = new Map<string, { account: string | null; at: number }>();

  constructor(accounts: Accounts, settings: Settings) {
    this.#db = accounts.db;
    this.#accounts = accounts;
    this.#settings = settings;
  }

  mount(router: Router) {
    router
      .add("/api/passkey/register/options", { POST: (request, ctx) => this.registerOptions(request, ctx) })
      .add("/api/passkey/register/verify", { POST: (request, ctx) => this.registerVerify(request, ctx) })
      .add("/api/passkey/login/options", {
        // No list of keys: the browser offers the ones it has for this site.
        POST: (request) => json({ challenge: this.#challenge(null), rpId: rpId(request), allow: [] }),
      })
      .add("/api/passkey/login/verify", { POST: (request) => this.loginVerify(request) })
      .add("/api/passkey/credentials", { GET: (_, ctx) => this.list(ctx) })
      .add("/api/passkey/credentials/:id", { DELETE: (_, ctx, id) => this.remove(ctx, id!) });
  }

  #challenge(account: string | null): string {
    const now = performance.now();
    // Oldest first, so expired ones are all at the front.
    for (const [key, { at }] of this.#challenges) {
      if (now - at < CHALLENGE_MS && this.#challenges.size < MAX_CHALLENGES) break;
      this.#challenges.delete(key);
    }
    const challenge = randomBytes(32).toString("base64url");
    this.#challenges.set(challenge, { account, at: now });
    return challenge;
  }

  /** Each challenge works once, for the ceremony and account it was made for. */
  #take(challenge: string, account: string | null) {
    const found = this.#challenges.get(challenge);
    this.#challenges.delete(challenge);
    if (!found || found.account !== account || performance.now() - found.at >= CHALLENGE_MS) {
      throw new HttpError(400, "That passkey request expired. Try again.");
    }
  }

  #me(ctx: RequestContext) {
    const me = ctx.viewer && this.#accounts.byId(ctx.viewer.accountId);
    if (!me) throw new HttpError(401, "Sign in first.");
    return me;
  }

  list(ctx: RequestContext): Response {
    const me = this.#me(ctx);
    return json(this.#db.all("SELECT id, label, created FROM passkeys WHERE account = ? ORDER BY created, id", me.id));
  }

  /** Removes one of your own passkeys, for example a lost phone's. */
  remove(ctx: RequestContext, id: string): Response {
    const me = this.#me(ctx);
    const removed = this.#db.durable(() =>
      this.#db.run("DELETE FROM passkeys WHERE id = ? AND account = ?", id, me.id),
    );
    return removed ? noContent() : failure(404, "Unknown passkey.");
  }

  registerOptions(request: Request, ctx: RequestContext): Response {
    const me = this.#me(ctx);
    return json({
      challenge: this.#challenge(me.id),
      rpId: rpId(request),
      rpName: this.#settings.get().name,
      userId: Buffer.from(me.id).toString("base64url"),
      userName: me.login,
      displayName: me.displayName,
      exclude: this.#db.all<{ id: string }>("SELECT id FROM passkeys WHERE account = ?", me.id).map((c) => c.id),
    });
  }

  async registerVerify(request: Request, ctx: RequestContext): Promise<Response> {
    const me = this.#me(ctx);
    const input = await readObject(request);
    const rp = rpId(request);
    const attestation = bytes(text(input, "attestationObject"));
    const label = Array.from(optionalText(input, "label")?.trim() || "Passkey").slice(0, 60).join("");
    this.#take(readClientData(bytes(text(input, "clientDataJSON")), "webauthn.create", rp), me.id);
    const credential = { ...readAttestation(attestation, rp), account: me.id, label, created: seconds() };
    // An id that is already registered keeps its owner and its key.
    if (!this.#db.durable(() => insertCredential(this.#db, credential))) {
      return failure(409, "This passkey is already added.");
    }
    return noContent();
  }

  /** Signs the browser in. */
  async loginVerify(request: Request): Promise<Response> {
    const input = await readObject(request);
    const rp = rpId(request);
    const id = text(input, "id").replace(/=+$/, "");
    const clientData = bytes(text(input, "clientDataJSON"));
    const auth = bytes(text(input, "authenticatorData"));
    const signature = bytes(text(input, "signature"));
    this.#take(readClientData(clientData, "webauthn.get", rp), null);

    const credential = this.#db.get<Credential>("SELECT * FROM passkeys WHERE id = ?", id);
    if (!credential) return failure(401, "This passkey isn't registered on this server.");
    if (auth.length < 37 || !(auth[32]! & USER_PRESENT) || !auth.subarray(0, 32).equals(sha256(rp))) {
      return failure(401, "The passkey answer is for another site.");
    }
    let valid = false;
    try {
      valid = verify("sha256", Buffer.concat([auth, sha256(clientData)]), publicKey(credential), signature);
    } catch {
      // A malformed signature is a wrong one.
    }
    if (!valid) return failure(401, "The passkey signature doesn't match.");
    // Keys that count must count up; a lower number means a copied key.
    // Synced passkeys always say 0.
    const counter = auth.readUInt32BE(33);
    if ((counter !== 0 || credential.counter !== 0) && counter <= credential.counter) {
      return failure(401, "This passkey answer was already used.");
    }
    if (counter !== credential.counter) this.#db.run("UPDATE passkeys SET counter = ? WHERE id = ?", counter, id);
    const account = this.#accounts.byId(credential.account);
    if (!account || account.disabled) return failure(403, "That account is disabled.");
    return json(publicAccount(account), 200, [this.#accounts.cookie(request, account)]);
  }
}

/** False when a credential with this id already exists. */
export function insertCredential(db: Db, c: Credential): boolean {
  return (
    db.run(
      `INSERT INTO passkeys (id, account, x, y, counter, label, created) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT DO NOTHING`,
      c.id,
      c.account,
      c.x,
      c.y,
      c.counter,
      c.label,
      c.created,
    ) > 0
  );
}
