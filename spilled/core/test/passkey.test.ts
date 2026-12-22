import assert from "node:assert/strict";
import { test } from "node:test";
import { readCbor } from "../src/cbor.ts";
import { Authenticator, register } from "./authenticator.ts";
import { openSite, withMember, withOwner } from "./helpers.ts";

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
