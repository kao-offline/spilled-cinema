import assert from "node:assert/strict";
import { createHmac, randomBytes, scryptSync } from "node:crypto";
import { test } from "node:test";
import { Accounts, validLogin } from "../src/accounts.ts";
import { Db } from "../src/db.ts";
import { alwaysOpen, guestAllowed } from "../src/guard.ts";
import { ipKey } from "../src/http.ts";
import type { Service } from "../src/index.ts";
import { hashPassword, verifyPassword } from "../src/password.ts";
import { slug } from "../src/settings.ts";
import { openSite, PASSWORD, withMember, withOwner } from "./helpers.ts";

test("argon2 round trip and older scrypt hashes", async () => {
  const secret = await hashPassword("correct horse");
  assert.match(secret, /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  assert.equal(await verifyPassword("correct horse", secret), true);
  assert.equal(await verifyPassword("wrong", secret), false);
  const key = scryptSync("legacy-pass", "saltsalt", 32, { N: 16384, r: 8, p: 1 }).toString("base64url");
  const legacy = { salt: "saltsalt", key, N: 16384, r: 8, p: 1, keyLength: 32 };
  assert.equal(await verifyPassword("legacy-pass", legacy), true);
  assert.equal(await verifyPassword("nope", legacy), false);
  assert.equal(await verifyPassword("", { ...legacy, key: "", keyLength: 0 }), false);
  assert.equal(await verifyPassword("x", "$argon2id$broken"), false);
});

test("guests only get enabled capabilities", () => {
  const caps = { search: true, stream: false, library: false, relay: false };
  assert.ok(guestAllowed("/api/search", caps));
  assert.ok(guestAllowed("/api/titles/site/movie/matrix", caps));
  assert.ok(!guestAllowed("/api/titles/site/movie/matrix/movie/play", caps));
  assert.ok(!guestAllowed("/api/stream", caps));
  assert.ok(!guestAllowed("/api/downloads", caps));
  assert.ok(!guestAllowed("/api/profiles", caps));
  assert.ok(alwaysOpen("/api/node/info"));
  assert.ok(alwaysOpen("/title/anything"));
  assert.ok(!alwaysOpen("/api/admin/accounts"));
  assert.ok(!alwaysOpen("//api/admin/accounts"));
  assert.ok(!alwaysOpen("/media/abc"));
});

test("logins and network names", () => {
  assert.ok(validLogin("jiří.n-1_2"));
  assert.ok(!validLogin("a"));
  assert.ok(!validLogin("has space"));
  assert.ok(!validLogin("x".repeat(41)));
  assert.equal(slug("  Movie Home!! "), "movie-home");
  assert.equal(slug("Čajovna"), "ajovna");
});

test("setup works once and signs the owner in", async (t) => {
  const site = await openSite(t);
  const visitor = site.browser();
  assert.equal((await visitor.get("/api/session")).body.setup, true);
  const early = await visitor.get("/api/profiles");
  assert.deepEqual([early.status, early.body.setup], [401, true]);
  assert.equal((await visitor.post("/api/setup", { login: "a", password: PASSWORD })).status, 400);
  assert.equal((await visitor.post("/api/setup", { login: "ada", password: "short" })).status, 400);

  // Two setups at the same moment: one owner.
  const answers = await Promise.all([
    visitor.post("/api/setup", { login: "Ada", password: PASSWORD }),
    site.browser().post("/api/setup", { login: "Eve", password: PASSWORD }),
  ]);
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409]);
  assert.equal((await site.browser().post("/api/setup", { login: "eve", password: PASSWORD })).status, 409);
});

test("sessions: sign in, survive a restart, sign out", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const session = await owner.get("/api/session");
  assert.equal(session.body.account.login, "ada");
  assert.equal(session.body.account.role, "owner");
  assert.equal(session.body.account.hasPassword, true);
  assert.ok(!JSON.stringify(session.body).includes("argon2"));
  await site.restart();
  assert.equal((await owner.get("/api/session")).body.account.login, "ada");
  assert.equal((await owner.post("/api/logout")).status, 204);
  assert.equal((await owner.get("/api/session")).body.account, null);
  assert.equal((await owner.get("/api/profiles")).status, 401);
});

test("the cookie is signed, scoped and never readable by scripts", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const answer = await site.browser().raw("POST", "/api/login", { login: "ada", password: PASSWORD });
  const cookie = answer.headers.getSetCookie()[0]!;
  assert.match(cookie, /^spilled_session=acct_[\w-]+\.\d+\.[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=31536000; Secure$/);

  const good = owner.cookies.get("spilled_session")!;
  const [id, issued, signature] = good.split(".") as [string, string, string];
  const signedWith = (key: Buffer, payload: string) => `${payload}.${createHmac("sha256", key).update(payload).digest("base64url")}`;
  const forged = [
    `${id}.${issued}.${"A".repeat(43)}`,
    `${id}.${Number(issued) + 1}.${signature}`,
    `acct_other.${issued}.${signature}`,
    signedWith(randomBytes(32), `${id}.${issued}`),
    `${id}.${signature}`,
    "",
    "..",
    `${id}.${issued}.`,
  ];
  for (const token of forged) {
    const thief = site.browser();
    thief.cookies.set("spilled_session", token);
    assert.equal((await thief.get("/api/profiles")).status, 401, token);
  }
  // Another site on the parent domain planted a cookie with the same name.
  const mixed = await site.browser().get("/api/profiles", { cookie: `spilled_session=planted; spilled_session=${good}` });
  assert.equal(mixed.status, 200);
});

test("sessions expire after a year", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-01-01") });
  const site = await openSite(t);
  const owner = await withOwner(site);
  t.mock.timers.setTime(Date.parse("2026-12-31"));
  assert.equal((await owner.get("/api/profiles")).status, 200);
  t.mock.timers.setTime(Date.parse("2027-01-02"));
  assert.equal((await owner.get("/api/profiles")).status, 401);
});

test("login attempts are limited per address, also when sent at once", async (t) => {
  const site = await openSite(t);
  await withOwner(site);
  const attacker = site.browser("198.51.100.1");
  const guesses = await Promise.all(Array.from({ length: 12 }, (_, i) => attacker.post("/api/login", { login: "ada", password: `guess-${i}` })));
  assert.equal(guesses.filter((g) => g.status === 401).length, 5);
  assert.equal(guesses.filter((g) => g.status === 429).length, 7);
  // The right password doesn't get through either while blocked.
  assert.equal((await attacker.post("/api/login", { login: "ada", password: PASSWORD })).status, 429);
  // Nobody else is affected.
  assert.equal((await site.browser("198.51.100.2").post("/api/login", { login: "ADA ", password: PASSWORD })).status, 200);
  assert.equal(ipKey("2001:db8:1:2:3:4:5:6"), ipKey("2001:db8:1:2::9"));
  assert.notEqual(ipKey("2001:db8:1:2::9"), ipKey("2001:db8:1:3::9"));
  assert.equal(ipKey("::ffff:10.0.0.1"), "10.0.0.1");
});

test("wrong and unknown logins look the same", async (t) => {
  const site = await openSite(t);
  await withOwner(site);
  const wrong = await site.browser("198.51.100.3").post("/api/login", { login: "ada", password: "not this one" });
  const unknown = await site.browser("198.51.100.4").post("/api/login", { login: "nobody", password: "not this one" });
  assert.deepEqual([wrong.status, wrong.body], [unknown.status, unknown.body]);
});

test("requests from other sites are refused", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const change = (headers: Record<string, string>) => {
    owner.headers = {};
    return owner.post("/api/profiles", { name: "Kid" }, headers);
  };
  assert.equal((await change({ "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await change({ "sec-fetch-site": "same-site" })).status, 403);
  assert.equal((await change({ origin: "https://evil.test" })).status, 403);
  assert.equal((await change({ origin: "null" })).status, 403);
  assert.equal((await change({ origin: "https://cinema.test.evil.test" })).status, 403);
  // Also before signing in, so nobody can be signed in as someone else.
  const login = await site.browser().post("/api/login", { login: "ada", password: PASSWORD }, { "sec-fetch-site": "cross-site" });
  assert.equal(login.status, 403);
  // A form can't send JSON.
  assert.equal((await owner.post("/api/profiles", '{"name":"Kid"}', { "content-type": "text/plain" })).status, 415);
  assert.equal((await owner.get("/api/profiles")).body.length, 1);

  assert.equal((await change({ origin: "https://cinema.test" })).status, 201);
  assert.equal((await change({ origin: "https://public.test", "x-forwarded-host": "public.test" })).status, 201);
});

test("changing the password signs other devices out", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const site = await openSite(t);
  const owner = await withOwner(site);
  const phone = site.browser();
  await phone.post("/api/login", { login: "ada", password: PASSWORD });
  t.mock.timers.tick(2000);
  assert.equal((await owner.post("/api/account/password", { current: "wrong one", password: "a new password" })).status, 401);
  assert.equal((await owner.post("/api/account/password", { password: "a new password" })).status, 401);
  assert.equal((await owner.post("/api/account/password", { current: PASSWORD, password: "short" })).status, 400);
  assert.equal((await owner.post("/api/account/password", { current: PASSWORD, password: "a new password" })).status, 204);
  assert.equal((await owner.get("/api/profiles")).status, 200);
  assert.equal((await phone.get("/api/profiles")).status, 401);
  assert.equal((await phone.post("/api/login", { login: "ada", password: PASSWORD })).status, 401);
  assert.equal((await phone.post("/api/login", { login: "ada", password: "a new password" })).status, 200);
});

const ADMIN_ROUTES: [string, string, unknown?][] = [
  ["GET", "/api/admin/accounts"],
  ["POST", "/api/admin/accounts", { login: "mallory", password: PASSWORD, owner: true }],
  ["PATCH", "/api/admin/accounts/ID", { owner: true }],
  ["DELETE", "/api/admin/accounts/ID"],
  ["GET", "/api/admin/settings"],
  ["PUT", "/api/admin/settings", { name: "Taken over", mode: "public" }],
];

test("every owner route refuses members and visitors", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const member = await withMember(site, owner, "bob");
  const memberId = (await member.get("/api/session")).body.account.id;
  const ownerId = (await owner.get("/api/session")).body.account.id;
  const before = (await owner.get("/api/admin/accounts")).body;
  for (const [method, path, body] of ADMIN_ROUTES) {
    for (const target of [memberId, ownerId]) {
      const url = path.replace("ID", target);
      assert.equal((await member.send(method, url, body)).status, 403, `${method} ${url} as a member`);
      assert.equal((await site.browser().send(method, url, body)).status, 401, `${method} ${url} signed out`);
      // The handler refuses too, should a caller ever skip the guard.
      const direct = new Request(`https://cinema.test${url}`, {
        method,
        headers: { "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const viewer = { accountId: memberId, role: "member" as const };
      assert.equal((await site.core.handle(direct, { viewer, clientIp: "" }))!.status, 403);
    }
  }
  // Other spellings of the address don't get past the guard.
  for (const path of ["/api/%61dmin/accounts", "//api/admin/accounts", "/API/admin/accounts", "/api/admin%2Faccounts"]) {
    const answer = await member.get(path);
    assert.ok(answer.status === 403 || answer.status === 404, `${path}: ${answer.status}`);
    assert.equal((await site.browser().get(path)).status, 401, path);
  }
  assert.deepEqual((await owner.get("/api/admin/accounts")).body, before);
  assert.equal((await owner.get("/api/admin/settings")).body.name, "Spilled Cinema");
});

test("the owner manages accounts", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const site = await openSite(t);
  const owner = await withOwner(site);
  const me = (await owner.get("/api/session")).body.account.id;
  const bob = await withMember(site, owner, "bob");
  const bobId = (await bob.get("/api/session")).body.account.id;
  const path = `/api/admin/accounts/${bobId}`;
  assert.equal((await owner.post("/api/admin/accounts", { login: "BOB", password: PASSWORD })).status, 409);
  assert.equal((await owner.send("PATCH", `/api/admin/accounts/nope`, { disabled: true })).status, 404);

  assert.equal((await owner.send("PATCH", path, { disabled: true })).status, 204);
  assert.equal((await bob.get("/api/profiles")).status, 401);
  assert.equal((await site.browser().post("/api/login", { login: "bob", password: PASSWORD })).status, 401);
  assert.equal((await owner.send("PATCH", path, { disabled: false, displayName: "Bobby" })).status, 204);
  assert.equal((await bob.get("/api/session")).body.account.displayName, "Bobby");

  // A password set by the owner ends Bob's sessions.
  t.mock.timers.tick(2000);
  assert.equal((await owner.send("PATCH", path, { password: "another password" })).status, 204);
  assert.equal((await bob.get("/api/profiles")).status, 401);

  // There is always an owner.
  assert.equal((await owner.send("PATCH", `/api/admin/accounts/${me}`, { owner: false })).status, 400);
  assert.equal((await owner.send("PATCH", `/api/admin/accounts/${me}`, { disabled: true })).status, 400);
  assert.equal((await owner.send("DELETE", `/api/admin/accounts/${me}`)).status, 400);
  assert.equal((await owner.send("PATCH", path, { owner: true })).status, 204);
  assert.equal((await owner.send("PATCH", `/api/admin/accounts/${me}`, { owner: false })).status, 204);
  assert.equal((await owner.get("/api/admin/accounts")).status, 403);
});

test("node settings", async (t) => {
  const site = await openSite(t, { settings: { name: "First Name", publicUrl: "https://first.test/" } });
  const owner = await withOwner(site);
  assert.deepEqual((await owner.get("/api/admin/settings")).body, {
    name: "First Name",
    mode: "private",
    capabilities: { search: true, stream: true, library: false, relay: true },
    publicUrl: "https://first.test",
  });
  const put = (body: unknown) => owner.send("PUT", "/api/admin/settings", body);
  assert.equal((await put({ name: "X", mode: "open" })).status, 400);
  assert.equal((await put({ name: "  ", mode: "public" })).status, 400);
  assert.equal((await put({ name: "X", mode: "public", publicUrl: "ftp://x" })).status, 400);
  assert.equal((await put({ mode: "public" })).status, 422);
  assert.equal((await put({ name: "X", mode: "public", capabilities: { search: true } })).status, 422);
  assert.equal((await put({ name: "Movie Night", mode: "public" })).status, 204);
  assert.equal((await owner.get("/api/session")).body.network, "movie-night");
  // The environment only fills in a new folder.
  await site.restart();
  assert.equal((await owner.get("/api/status")).body.nodeName, "Movie Night");
  assert.equal((await owner.get("/api/status")).body.publicUrl, null);
});

const echo: Service = {
  handle: async (request, ctx) => {
    const { pathname } = new URL(request.url);
    return pathname.startsWith("/api/") || pathname.startsWith("/media/") ? Response.json({ pathname, ctx }) : null;
  },
  close: async () => {},
};

test("guests see the library as soon as the owner shares it, and no longer", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const guest = site.browser("198.51.100.9");
  const change = async (mode: string, library: boolean) => {
    const capabilities = { search: true, stream: true, library, relay: true };
    assert.ok((await owner.send("PUT", "/api/admin/settings", { name: "X", mode, capabilities })).status < 300);
    // What the getter says is what the guard does.
    const refused = (await guest.get("/media/x")).status === 401;
    assert.equal(site.core.guestsSeeLibrary(), !refused);
    return site.core.guestsSeeLibrary();
  };
  assert.equal(site.core.guestsSeeLibrary(), false, "a new server is private");
  assert.equal(await change("public", true), true);
  assert.equal(await change("private", true), false);
  assert.equal(await change("public", false), false);
  assert.equal(await change("public", true), true);
  await site.restart();
  assert.equal(site.core.guestsSeeLibrary(), true);
});

test("guests of a public node are limited to its capabilities and rate", async (t) => {
  const site = await openSite(t, {}, [echo]);
  const owner = await withOwner(site);
  const guest = site.browser("198.51.100.9");
  assert.equal((await guest.get("/api/search?q=x")).status, 401);
  await owner.send("PUT", "/api/admin/settings", {
    name: "Open",
    mode: "public",
    capabilities: { search: true, stream: false, library: false, relay: false },
  });
  assert.equal((await guest.get("/api/session")).body.guest, true);
  assert.equal((await guest.get("/api/search?q=x")).status, 200);
  assert.equal((await guest.get("/api/titles/a/movie/b/movie/play")).status, 401);
  assert.equal((await guest.get("/api/titles/a/movie/b/movie/pla%79")).status, 401);
  assert.equal((await guest.get("/api/titles/a/movie/b/movie%2Fplay")).status, 401);
  assert.equal((await guest.get("/api/stream?url=x")).status, 401);
  assert.equal((await guest.get("/api/downloads")).status, 401);
  assert.equal((await guest.get("/media/abc")).status, 401);
  const answers = await Promise.all(Array.from({ length: 330 }, () => guest.get("/api/search")));
  assert.ok(answers.filter((a) => a.status === 429).length >= 20);
  assert.equal((await site.browser("198.51.100.10").get("/api/search")).status, 200);
  assert.equal((await owner.get("/api/search")).body.ctx.viewer.role, "owner");
});

test("malformed requests get clear answers", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  assert.equal((await owner.post("/api/login", "{oops")).status, 400);
  assert.equal((await owner.post("/api/login", "[]")).status, 422);
  assert.equal((await owner.post("/api/login", { login: "ada" })).status, 422);
  assert.equal((await owner.post("/api/login", { login: "ada", password: "x".repeat(70_000) })).status, 413);
  const wrongMethod = await owner.get("/api/login");
  assert.deepEqual([wrongMethod.status, wrongMethod.headers.get("allow")], [405, "POST"]);
  assert.equal((await owner.get("/api/nothing/here")).status, 404);
  assert.equal((await owner.get("/api/%zz")).status, 400);
});

test("accounts from the environment", async (t) => {
  const verifier = { login: "checker", password: "checker password" };
  const site = await openSite(t, { verifier });
  // The first account must be an owner, so setup still works.
  assert.equal((await site.browser().get("/api/session")).body.setup, true);
  await site.restart({ adminPassword: PASSWORD, verifier });
  await site.restart({ adminPassword: "something else entirely", verifier });
  const admin = site.browser();
  assert.equal((await admin.post("/api/login", { login: "admin", password: PASSWORD })).status, 200);
  const accounts = (await admin.get("/api/admin/accounts")).body;
  assert.deepEqual(accounts.map((a: any) => [a.login, a.role]), [["admin", "owner"], ["checker", "member"]]);
});

test("a login id from the first version still works", async () => {
  const db = new Db(":memory:");
  const accounts = new Accounts(db);
  accounts.insert({ id: "acct_1", login: "ada", displayName: "Ada", role: "owner", password: null, disabled: false, createdAt: 1, sessionsAfter: 0, legacyId: "admin_AbC" });
  assert.equal(accounts.byLogin(" admin_AbC ")?.id, "acct_1");
  assert.equal(accounts.byLogin("admin_abc"), undefined);
  db.close();
});
