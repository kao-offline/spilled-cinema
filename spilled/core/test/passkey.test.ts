import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { test } from "node:test";
import { readCbor } from "../src/cbor.ts";
import { type Browser, openSite, withMember, withOwner } from "./helpers.ts";

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest();

function cbor(value: unknown): Buffer {
  const head = (major: number, n: number) =>
    n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  if (typeof value === "number") return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === "string") return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]);
  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value]);
  const entries = [...(value as Map<unknown, unknown>)];
  return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, v]) => [cbor(k), cbor(v)])]);
}

/** A phone or security key holding one passkey. */
class Authenticator {
  id = randomBytes(20);
  counter: number;
  keys = generateKeyPairSync("ec", { namedCurve: "P-256" });
  constructor(counter = 1) {
    this.counter = counter;
  }

  #auth(rp: string, flags: number, extra = Buffer.alloc(0)) {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    return Buffer.concat([sha256(rp), Buffer.from([flags]), counter, extra]);
  }

  clientData(type: string, challenge: string, origin: string) {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  }

  create(options: any, origin = "https://cinema.test", algorithm = -7) {
    const jwk = this.keys.publicKey.export({ format: "jwk" });
    const key = cbor(new Map<number, unknown>([[1, 2], [3, algorithm], [-1, 1], [-2, Buffer.from(jwk.x!, "base64url")], [-3, Buffer.from(jwk.y!, "base64url")]]));
    const attested = Buffer.concat([Buffer.alloc(16), Buffer.from([0, this.id.length]), this.id, key]);
    const object = cbor(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", this.#auth(options.rpId, 0x45, attested)]]));
    return {
      label: "Phone",
      clientDataJSON: this.clientData("webauthn.create", options.challenge, origin).toString("base64url"),
      attestationObject: object.toString("base64url"),
    };
  }

  get(options: any, origin = "https://cinema.test", rp = options.rpId) {
    const clientData = this.clientData("webauthn.get", options.challenge, origin);
    const auth = this.#auth(rp, 0x05);
    return {
      id: this.id.toString("base64url"),
      clientDataJSON: clientData.toString("base64url"),
      authenticatorData: auth.toString("base64url"),
      signature: sign("sha256", Buffer.concat([auth, sha256(clientData)]), this.keys.privateKey).toString("base64url"),
    };
  }
}

async function register(browser: Browser, device: Authenticator) {
  const options = await browser.post("/api/passkey/register/options");
  return browser.post("/api/passkey/register/verify", device.create(options.body));
}

test("a passkey signs its owner in", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const phone = new Authenticator();
  const options = (await owner.post("/api/passkey/register/options")).body;
  assert.equal(options.rpId, "cinema.test");
  assert.equal(options.userName, "ada");
  assert.deepEqual(options.exclude, []);
  assert.equal((await register(owner, phone)).status, 204);
  assert.deepEqual((await owner.post("/api/passkey/register/options")).body.exclude, [phone.id.toString("base64url")]);

  await site.restart();
  const visitor = site.browser();
  const login = (await visitor.post("/api/passkey/login/options")).body;
  assert.deepEqual(login.allow, []);
  phone.counter++;
  const answer = await visitor.post("/api/passkey/login/verify", phone.get(login));
  assert.deepEqual([answer.status, answer.body.login], [200, "ada"]);
  assert.equal((await visitor.get("/api/profiles")).status, 200);
});

test("a passkey answer works once, here, and only when signed", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const phone = new Authenticator(5);
  await register(owner, phone);
  const visitor = site.browser();
  const options = async () => (await visitor.post("/api/passkey/login/options")).body;
  const attempt = (body: unknown) => visitor.post("/api/passkey/login/verify", body);

  phone.counter = 6;
  const answer = phone.get(await options());
  assert.equal((await attempt(answer)).status, 200);
  assert.equal((await attempt(answer)).status, 400, "the challenge was used");
  assert.equal((await attempt(phone.get(await options()))).status, 401, "the counter did not go up");
  phone.counter = 0;
  assert.equal((await attempt(phone.get(await options()))).status, 401, "a counting key can't stop counting");
  phone.counter = 7;
  assert.equal((await attempt(phone.get(await options(), "https://evil.test"))).status, 400);
  assert.equal((await attempt(phone.get(await options(), "http://cinema.test"))).status, 400);
  assert.equal((await attempt(phone.get(await options(), "https://cinema.test", "evil.test"))).status, 401);
  assert.equal((await attempt(phone.get({ rpId: "cinema.test", challenge: "made-up" }))).status, 400);
  const tampered = phone.get(await options());
  assert.equal((await attempt({ ...tampered, signature: Buffer.from("nonsense").toString("base64url") })).status, 401);
  const stranger = new Authenticator();
  stranger.id = phone.id;
  stranger.counter = 9;
  assert.equal((await attempt(stranger.get(await options()))).status, 401, "another key with the same id");
  assert.equal((await attempt(new Authenticator().get(await options()))).status, 401, "never registered");
  // A challenge for adding a passkey is no good for signing in.
  const adding = (await owner.post("/api/passkey/register/options")).body;
  assert.equal((await attempt(phone.get(adding))).status, 400);
  assert.equal((await attempt(phone.get(await options()))).status, 200);
});

test("synced passkeys always count zero", async (t) => {
  const site = await openSite(t);
  const synced = new Authenticator(0);
  await register(await withOwner(site), synced);
  for (let i = 0; i < 2; i++) {
    const visitor = site.browser();
    const options = (await visitor.post("/api/passkey/login/options")).body;
    assert.equal((await visitor.post("/api/passkey/login/verify", synced.get(options))).status, 200);
  }
});

test("adding a passkey is tied to the account and can't take one over", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const bob = await withMember(site, owner, "bob");
  const phone = new Authenticator();
  assert.equal((await site.browser().post("/api/passkey/register/options")).status, 401);
  // Someone else's challenge.
  const options = (await owner.post("/api/passkey/register/options")).body;
  assert.equal((await bob.post("/api/passkey/register/verify", phone.create(options))).status, 400);
  assert.equal((await owner.post("/api/passkey/register/verify", phone.create(options))).status, 400, "spent");
  assert.equal((await register(owner, phone)).status, 204);
  // Bob registers a key of his own under the owner's credential id.
  const copy = new Authenticator();
  copy.id = phone.id;
  assert.equal((await register(bob, copy)).status, 409);

  const wrongSite = (await owner.post("/api/passkey/register/options")).body;
  assert.equal((await owner.post("/api/passkey/register/verify", new Authenticator().create({ ...wrongSite, rpId: "evil.test" }))).status, 400);
  const rsa = (await owner.post("/api/passkey/register/options")).body;
  assert.equal((await owner.post("/api/passkey/register/verify", new Authenticator().create(rsa, "https://cinema.test", -257))).status, 400);
  const junk = (await owner.post("/api/passkey/register/options")).body;
  const broken = { ...new Authenticator().create(junk), attestationObject: "oWhhdXRoRGF0YVkP" };
  assert.equal((await owner.post("/api/passkey/register/verify", broken)).status, 400);

  // Only your own passkeys are listed and removed.
  const id = phone.id.toString("base64url");
  assert.deepEqual((await bob.get("/api/passkey/credentials")).body, []);
  assert.equal((await bob.send("DELETE", `/api/passkey/credentials/${id}`)).status, 404);
  assert.deepEqual((await owner.get("/api/passkey/credentials")).body.map((c: any) => [c.id, c.label]), [[id, "Phone"]]);
  assert.equal((await owner.send("DELETE", `/api/passkey/credentials/${id}`)).status, 204);
  const login = (await owner.post("/api/passkey/login/options")).body;
  assert.equal((await owner.post("/api/passkey/login/verify", phone.get(login))).status, 401);
});

test("a disabled account can't use its passkey", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const bob = await withMember(site, owner, "bob");
  const phone = new Authenticator(0);
  await register(bob, phone);
  const id = (await bob.get("/api/session")).body.account.id;
  await owner.send("PATCH", `/api/admin/accounts/${id}`, { disabled: true });
  const visitor = site.browser();
  const options = (await visitor.post("/api/passkey/login/options")).body;
  const answer = await visitor.post("/api/passkey/login/verify", phone.get(options));
  assert.equal(answer.status, 403);
  assert.equal(visitor.cookies.size, 0);
});

test("CBOR refuses malformed data", () => {
  assert.throws(() => readCbor(Buffer.from([0x5a, 0xff, 0xff, 0xff, 0xff])), RangeError);
  assert.throws(() => readCbor(Buffer.from([0x9b, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, 0xff])), RangeError);
  assert.throws(() => readCbor(Buffer.alloc(100_000, 0x81)), RangeError);
  assert.throws(() => readCbor(Buffer.alloc(0)), RangeError);
});
