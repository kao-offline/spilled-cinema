import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, createHmac, randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { exportTo } from "../src/export.ts";
import { importInto, merge, mergeList } from "../src/import.ts";
import { convertProgress, locate, loginFrom, readLegacyFolder } from "../src/legacy.ts";
import { hashPassword } from "../src/password.ts";
import { readRustFolder } from "../src/snapshot.ts";
import { Authenticator, register } from "./authenticator.ts";
import { type Browser, openSite, PASSWORD, tempDir } from "./helpers.ts";
import { binary, newServer, options, rustServer, until } from "./rust.ts";

const HOUR = 3_600_000;
const title = (slug: string, more = {}) => ({ provider: "site", kind: "movie", slug, title: slug.toUpperCase(), favorite: false, at: 1, ...more });

/** A made-up data folder in the Rust server's format. */
async function rustFolder(t: TestContext, change: (files: Record<string, any>) => void = () => {}) {
  const folder = tempDir(t);
  const sessionKey = randomBytes(32);
  const key = scryptSync("older password", "saltsalt", 32, { N: 16384, r: 8, p: 1 }).toString("base64url");
  const now = Date.now();
  const files: Record<string, any> = {
    "accounts.json": {
      accounts: [
        { id: "acct_ada", login: "ada", displayName: "Ada", role: "owner", password: await hashPassword(PASSWORD), disabled: false, createdAt: 100, sessionsAfter: 0 },
        { id: "acct_bob", login: "bob", displayName: "Bob", role: "member", password: { salt: "saltsalt", key, N: 16384, r: 8, p: 1, keyLength: 32 }, disabled: false, createdAt: 200, sessionsAfter: 0, legacyId: "watcher_b0b" },
        { id: "acct_eve", login: "eve", displayName: "Eve", role: "member", disabled: true, createdAt: 300, sessionsAfter: 0 },
      ],
    },
    "node.json": { name: "Movie Home", mode: "public", capabilities: { search: true, stream: false, library: true, relay: false }, publicUrl: "https://cinema.test" },
    "profiles.json": {
      profiles: [
        { id: "p-ada", name: "Ada", color: "#d9f680", account: "acct_ada" },
        { id: "p-kid", name: "Kid", color: "#7fd6f6", account: "acct_ada" },
        { id: "p-bob", name: "Bob", color: "#d9f680", account: "acct_bob" },
      ],
      progress: {
        "p-ada": { "site:movie:one/movie": { t: 10, d: 100, at: now - 5 * HOUR, title: "Žluťoučký" }, "site:movie:two/movie": { t: 20, d: 100, at: now - 4 * HOUR } },
        "p-bob": { "site:movie:one/movie": { t: 30, d: 100, at: now - 3 * HOUR } },
      },
      list: { "p-ada": [title("one", { favorite: true }), title("two"), title("three")], "p-kid": [title("cartoon")] },
    },
    "passkeys.json": [{ id: "cGFzcw", account: "acct_ada", x: "eA", y: "eQ", counter: 7, label: "Phone", created: 5 }],
    "peers.json": [{ network: "other", name: "Other", url: "https://other.test", mode: "public", capabilities: { search: true, stream: true, library: false, relay: true }, seenAt: Math.floor(now / 1000) }],
    "remote-sessions.json": { "r3m0te": { network: "other", url: "https://other.test", cookie: "acct_x.1.sig" } },
    "artwork.json": { "site/movie/one": { poster: "https://image.test/1.jpg" }, "site/movie/two": { logo: "https://image.test/2.png" } },
    "links.json": { "movie:1": { sites: [], checked: 1 } },
  };
  change(files);
  const save = () => {
    for (const [name, value] of Object.entries(files)) writeFileSync(join(folder, name), typeof value === "string" ? value : JSON.stringify(value));
    // As if written an hour ago.
    utimesSync(join(folder, "profiles.json"), new Date(now - HOUR), new Date(now - HOUR));
  };
  save();
  writeFileSync(join(folder, "session.key"), sessionKey);
  const cookie = (account: string, issued = Math.floor(now / 1000) - 1000) => {
    const payload = `${account}.${issued}`;
    return `${payload}.${createHmac("sha256", sessionKey).update(payload).digest("base64url")}`;
  };
  return { folder, files, save, cookie, now };
}

const digest = (folder: string) =>
  Object.fromEntries(readdirSync(folder).sort().map((name) => [name, createHash("sha256").update(readFileSync(join(folder, name))).digest("hex")]));

const state = async (browser: Browser, profile: string) => (await browser.get(`/api/profiles/${profile}/state`)).body;
const slugs = (list: any[]) => list.map((item) => item.slug);

test("everything arrives and people stay signed in", async (t) => {
  const old = await rustFolder(t);
  const before = digest(old.folder);
  const target = tempDir(t);
  const { counts, notes } = importInto(target, readRustFolder(old.folder));
  assert.deepEqual(digest(old.folder), before, "the source is only read");
  assert.deepEqual(counts, {
    accounts: { found: 3, added: 3, updated: 0 },
    passkeys: { found: 1, added: 1, updated: 0 },
    profiles: { found: 3, added: 3, updated: 0 },
    "saved titles": { found: 4, added: 4, updated: 0 },
    favourites: { found: 1, added: 1, updated: 0 },
    "watch progress": { found: 3, added: 3, updated: 0 },
    "other servers": { found: 1, added: 1, updated: 0 },
    "sign-ins on other servers": { found: 1, added: 1, updated: 0 },
    "artwork choices": { found: 2, added: 2, updated: 0 },
  });
  assert.deepEqual(notes, []);

  const site = await openSite(t, { dataPath: target });
  const ada = site.browser();
  ada.cookies.set("spilled_session", old.cookie("acct_ada"));
  assert.equal((await ada.get("/api/session")).body.account.login, "ada");
  assert.deepEqual((await ada.get("/api/profiles")).body.map((p: any) => p.name), ["Ada", "Kid"]);
  const data = old.files["profiles.json"];
  assert.deepEqual(await state(ada, "p-ada"), { progress: data.progress["p-ada"], list: data.list["p-ada"] });
  assert.deepEqual((await ada.get("/api/admin/settings")).body, old.files["node.json"]);
  assert.equal((await ada.get("/api/passkey/credentials")).body.length, 1);
  assert.equal((await site.browser().post("/api/login", { login: "ada", password: PASSWORD })).status, 200);
  assert.equal((await site.browser("203.0.113.8").post("/api/login", { login: "bob", password: "older password" })).status, 200);
  assert.equal((await site.browser("203.0.113.9").post("/api/login", { login: "watcher_b0b", password: "older password" })).status, 200);
  const eve = site.browser();
  eve.cookies.set("spilled_session", old.cookie("acct_eve"));
  assert.equal((await eve.get("/api/session")).body.account, null, "disabled stays disabled");
  assert.deepEqual(JSON.parse(readFileSync(join(target, "artwork.json"), "utf8")), old.files["artwork.json"]);
  assert.ok(existsSync(join(target, "links.json")));
  // The next session is signed with the old key, so switching back works too.
  const fresh = site.browser("203.0.113.10");
  await fresh.post("/api/login", { login: "ada", password: PASSWORD });
  const [, issued] = fresh.cookies.get("spilled_session")!.split(".");
  assert.equal(fresh.cookies.get("spilled_session"), old.cookie("acct_ada", Number(issued)));
});

test("a dry run counts and changes nothing", async (t) => {
  const old = await rustFolder(t);
  const target = tempDir(t);
  const dry = importInto(target, readRustFolder(old.folder), { dryRun: true });
  assert.equal(dry.counts.accounts!.added, 3);
  assert.deepEqual(readdirSync(target), []);
  assert.deepEqual(importInto(target, readRustFolder(old.folder)), dry);
  const before = digest(target);
  assert.equal(importInto(target, readRustFolder(old.folder), { dryRun: true }).counts.accounts!.added, 0);
  assert.equal(digest(target)["core.db"], before["core.db"]);
});

test("importing again brings only what is new, also while the server runs", async (t) => {
  const old = await rustFolder(t);
  const target = tempDir(t);
  importInto(target, readRustFolder(old.folder));
  const again = importInto(target, readRustFolder(old.folder)).counts;
  for (const [kind, { added, updated }] of Object.entries(again)) assert.deepEqual([added, updated], [0, 0], kind);

  const site = await openSite(t, { dataPath: target });
  const ada = site.browser();
  ada.cookies.set("spilled_session", old.cookie("acct_ada"));
  await state(ada, "p-ada");
  // Meanwhile here…
  const newer = { t: 90, d: 100, at: old.now };
  await ada.post("/api/profiles/p-ada/progress", { "site:movie:one/movie": newer });
  await ada.send("PATCH", "/api/profiles/p-ada/list", { set: [title("four"), title("two", { favorite: true })], remove: [title("three")] });
  await ada.send("DELETE", "/api/profiles/p-kid");
  await ada.send("PATCH", "/api/admin/accounts/acct_bob", { displayName: "Bobby" });
  await ada.send("DELETE", "/api/passkey/credentials/cGFzcw");
  // …and there.
  const data = old.files["profiles.json"];
  data.progress["p-ada"]["site:movie:one/movie"] = { t: 50, d: 100, at: old.now - 2 * HOUR };
  data.progress["p-ada"]["site:movie:two/movie"] = { t: 60, d: 100, at: old.now - 2 * HOUR };
  data.progress["p-ada"]["site:movie:six/movie"] = { t: 1, d: 100, at: old.now + 99 * HOUR };
  data.list["p-ada"] = [title("five"), title("two", { tmdbId: 2 }), title("three")];
  data.list["p-kid"].push(title("more"));
  const accounts = old.files["accounts.json"].accounts;
  accounts[1].password = await hashPassword("password from there");
  accounts[1].sessionsAfter = Math.floor(old.now / 1000) - 500;
  accounts.push({ id: "acct_new", login: "newcomer", displayName: "New", role: "member", disabled: false, createdAt: 1, sessionsAfter: 0 });
  old.files["node.json"].name = "Renamed";
  old.save();

  const { counts } = importInto(target, readRustFolder(old.folder));
  assert.deepEqual([counts.accounts!.added, counts.accounts!.updated], [1, 1]);
  const now = await state(ada, "p-ada");
  assert.deepEqual(now.progress["site:movie:one/movie"], newer, "newer here");
  assert.equal(now.progress["site:movie:two/movie"].t, 60, "newer there");
  assert.ok(now.progress["site:movie:six/movie"].at <= Date.now(), "a clock running ahead");
  assert.deepEqual(slugs(now.list), ["five", "four", "two"], "added on both sides; three was removed here, one there");
  assert.deepEqual([now.list[2].favorite, now.list[2].tmdbId], [true, 2]);
  assert.deepEqual((await ada.get("/api/profiles")).body.map((p: any) => p.id), ["p-ada"], "deleted here stays deleted");
  assert.deepEqual((await ada.get("/api/passkey/credentials")).body, []);
  const bob = (await ada.get("/api/admin/accounts")).body.find((a: any) => a.id === "acct_bob");
  assert.equal(bob.displayName, "Bobby");
  assert.equal((await site.browser().post("/api/login", { login: "bob", password: "password from there" })).status, 200);
  const session = site.browser();
  session.cookies.set("spilled_session", old.cookie("acct_bob"));
  assert.equal((await session.get("/api/session")).body.account, null, "signed out by the password change there");
  assert.equal((await ada.get("/api/admin/settings")).body.name, "Renamed");
  for (const [kind, { added, updated }] of Object.entries(importInto(target, readRustFolder(old.folder)).counts)) assert.deepEqual([added, updated], [0, 0], kind);
});

test("an account removed on the old server is closed here, not deleted", async (t) => {
  const old = await rustFolder(t);
  const target = tempDir(t);
  importInto(target, readRustFolder(old.folder));
  const [ada, bob] = old.files["accounts.json"].accounts;
  old.files["accounts.json"].accounts = [ada];
  old.save();
  const { notes } = importInto(target, readRustFolder(old.folder));
  assert.match(notes.join("\n"), /"bob" was removed on the old server/);
  const site = await openSite(t, { dataPath: target });
  const browser = site.browser();
  browser.cookies.set("spilled_session", old.cookie(bob.id));
  assert.equal((await browser.get("/api/session")).body.account, null);
  // Another server's folder by mistake: nobody is locked out.
  old.files["accounts.json"].accounts = [{ ...ada, id: "acct_other", login: "other" }];
  old.save();
  assert.throws(() => importInto(target, readRustFolder(old.folder)), /not the server that was imported before/);
});

test("damaged or odd folders import nothing", async (t) => {
  const target = tempDir(t);
  const refuses = async (change: (files: Record<string, any>) => void, message: RegExp) => {
    const { folder } = await rustFolder(t, change);
    assert.throws(() => importInto(target, readRustFolder(folder)), message);
    assert.deepEqual(readdirSync(target), []);
  };
  await refuses((f) => (f["profiles.json"] = '{"profiles":[{"id":"p'), /profiles\.json is damaged/);
  await refuses((f) => (f["passkeys.json"] = ""), /passkeys\.json is damaged/);
  await refuses((f) => (f["accounts.json"] = { accounts: [{ login: "x" }] }), /accounts\.json doesn't look like/);
  await refuses((f) => (f["accounts.json"].accounts[0].password = { hash: 1 }), /password of "ada"/);
  await refuses((f) => delete f["accounts.json"], /no accounts\.json/);
  const partial = await rustFolder(t, (f) => ["peers.json", "node.json", "artwork.json"].forEach((name) => delete f[name]));
  assert.equal(importInto(target, readRustFolder(partial.folder)).notes.length, 3);
});

test("the same login on both servers is not mixed up", async (t) => {
  const old = await rustFolder(t);
  const target = tempDir(t);
  const site = await openSite(t, { dataPath: target });
  const owner = site.browser();
  await owner.post("/api/setup", { login: "ada", password: "another password" });
  assert.throws(() => importInto(target, readRustFolder(old.folder)), /Both servers have an account called "ada"/);
  assert.equal((await owner.get("/api/admin/accounts")).body.length, 1);
});

test("merging", () => {
  assert.deepEqual(merge({ a: 1, b: 1, c: 1 }, { a: 2, b: 1, c: 3 }, { a: 1, b: 5, c: 4 }), { a: 2, b: 5, c: 3 });
  assert.deepEqual(merge<any>({ a: 1, b: 1 }, { a: 1, b: 2 }, {}), { b: 2 });
  assert.deepEqual(merge<any>({}, { a: 1 }, { a: 2, b: 2 }), { a: 1, b: 2 });
  const [a, b] = [title("a"), title("b")];
  assert.deepEqual(mergeList(undefined, [], [a, b, a]), [a, b, a], "the first time, the list is taken as it is");
  assert.deepEqual(mergeList([a, b], [b, a], [a, b]), [b, a]);
  assert.deepEqual(mergeList([a], [{ ...a, favorite: true }], []), [{ ...a, favorite: true }]);
  assert.deepEqual(mergeList([a], [{ ...a, tmdbId: 1 }], []), []);
});

// ---------------------------------------------------------- the first version

test("old shows and progress keys", () => {
  const silo = locate({ slug: "silo", title: "Silo", externalIds: { tmdb: "125988" } });
  assert.deepEqual([silo.provider, silo.slug, silo.tmdbId], ["svetserialu", "silo", 125988]);
  const film = locate({ slug: "bombuj-interstellar", mediaType: "movie" });
  assert.deepEqual([film.provider, film.kind, film.slug], ["bombuj", "movie", "interstellar"]);
  const gone = locate({ slug: "vidking-movie-281957", mediaType: "movie" });
  assert.deepEqual([gone.provider, gone.tmdbId], [undefined, 281957]);
  assert.deepEqual([locate({ slug: "vidking-55" }).kind, locate({ slug: "vidking-55" }).tmdbId], ["series", 55]);
  const shows = [{ old: "silo", item: silo }];
  const record = { position: 120.5, duration: 3000, watched: false, updatedAt: 5 };
  const [key, entry] = convertProgress("serial:tmdb:125988:2:3", record, shows)!;
  assert.equal(key, "svetserialu:series:silo/s02e03");
  assert.deepEqual([entry.t, entry.d, entry.label], [120, 3000, "S02E03"]);
  assert.equal(convertProgress("movie:tmdb:9398:1:1", record, shows)![0], "tmdb:movie:9398/movie");
  assert.equal(convertProgress("serial:slug:unknown:1:1", record, shows), null);
  assert.equal(convertProgress("nonsense", record, shows), null);
});

test("logins from names are unique", () => {
  const taken = new Set<string>();
  assert.deepEqual(["Žofie Nováková", "Žofie Nováková", "!", "Ann-Marie O'Neil"].map((name) => loginFrom(name, taken)), ["zofie.novakova", "zofie.novakova2", "user", "ann.marie.o.neil"]);
});

/** A made-up folder in the first version's format. */
function legacyFolder(t: TestContext): string {
  const folder = tempDir(t);
  const db = new DatabaseSync(join(folder, "node.db"));
  const key = scryptSync(PASSWORD, "c2FsdA", 64, { N: 16384, r: 8, p: 1 }).toString("base64url");
  const passwordHash = { algorithm: "scrypt", salt: "c2FsdA", key, N: 16384, r: 8, p: 1, keyLength: 64 };
  const shows = [
    { slug: "silo", title: "Silo", externalIds: { tmdb: "125988" }, isFavorite: true, importedAt: 1000, posterUrl: "https://image.tmdb.org/t/p/w500/a.jpg", artwork: { posterUrl: "https://image.tmdb.org/t/p/original/a.jpg", bannerUrl: "https://image.tmdb.org/t/p/w1280/a.jpg", backdropUrl: "https://image.tmdb.org/t/p/w1280/b.jpg", clearLogoUrl: "https://image.tmdb.org/t/p/w500/c.png" }, metadata: { years: "2023 - CSFD 80%", description: "Deep." }, episodes: [{ seasonNumber: 2, episodeNumber: 1, episodeTitle: "Two", watched: true }, { seasonNumber: 1, episodeNumber: 1, episodeTitle: "One", watched: true }, { seasonNumber: 1, episodeNumber: 2, watched: false }] },
    { slug: "bombuj-interstellar", mediaType: "movie", title: "Interstellar", externalIds: { tmdb: 157336 } },
    { slug: "vidking-tv-88329", title: "Hawkeye", importedAt: 3 },
    { slug: "file:local", title: "Mine" },
  ];
  const playbackProgress = {
    "serial:tmdb:125988:1:1": { position: 61.7, duration: 3000.9, watched: false, updatedAt: 5000 },
    "movie:tmdb:157336:1:1": { position: 1, duration: 10000, watched: true, updatedAt: 6000 },
    "serial:slug:vidking-tv-88329:1:6": { position: 5, duration: 10, updatedAt: 7000 },
    "serial:tmdb:42:1:6": { position: 5, duration: 10, updatedAt: 8000 },
  };
  const tables: Record<string, object[]> = {
    admin_accounts: [{ adminId: "admin_1", displayName: "Žofie", passwordHash, createdAt: 1_600_000_000_000 }],
    watcher_accounts: [
      { watcherId: "watcher_1", displayName: "žofie", passwordHash, createdAt: 1_600_000_001_000 },
      { watcherId: "watcher_2", displayName: "Bob", createdAt: 1_600_000_002_000, disabledAt: 5 },
    ],
    profiles: [{ watcherId: "watcher_1", profileId: "prof_main", displayName: "Main" }, { watcherId: "watcher_1", profileId: "prof_kid", displayName: "Kid" }],
    profile_state: [
      { accountId: "watcher_1", profileId: "prof_main", libraryState: { shows }, playbackProgress },
      { accountId: "watcher_1", profileId: "$library", libraryState: { shows: [{ slug: "ignored" }] } },
      { accountId: "watcher_1", profileId: "$device:x" },
      { accountId: "watcher_2", profileId: "$library", libraryState: { shows: [{ slug: "silo", title: "Silo" }] } },
    ],
  };
  for (const [table, rows] of Object.entries(tables)) {
    db.exec(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, payload TEXT NOT NULL)`);
    for (const row of rows) db.prepare(`INSERT INTO ${table} (payload) VALUES (?)`).run(JSON.stringify(row));
  }
  db.close();
  writeFileSync(join(folder, "spilled.private.json"), JSON.stringify({ privateNode: { nodeName: "Old Home", enabled: true }, publicCapabilities: { spillshare: true, fetch: true, stream: false } }));
  writeFileSync(join(folder, "network.json"), JSON.stringify({ networkName: "old-home" }));
  return folder;
}

test("the first version's data", async (t) => {
  const folder = legacyFolder(t);
  const before = digest(folder);
  const target = tempDir(t);
  const { counts } = importInto(target, readLegacyFolder(folder));
  assert.deepEqual(digest(folder), before);
  assert.deepEqual([counts.accounts!.added, counts.profiles!.added], [2, 3]);
  for (const [kind, { added, updated }] of Object.entries(importInto(target, readLegacyFolder(folder)).counts)) assert.deepEqual([added, updated], [0, 0], kind);
  const site = await openSite(t, { dataPath: target });
  const browser = site.browser();
  const { body } = await browser.post("/api/login", { login: "zofie", password: PASSWORD });
  assert.equal(body.role, "owner", "the two accounts of the owner became one");
  assert.deepEqual((await browser.get("/api/profiles")).body.map((p: any) => p.name), ["Main", "Kid"]);
  const main = await state(browser, "legacy-watcher1-profmain");
  assert.deepEqual(slugs(main.list), ["silo", "interstellar", undefined]);
  assert.equal(main.progress["svetserialu:series:silo/s01e01"].t, 61);
  assert.equal(main.progress["svetserialu:series:silo/s02e01"].t, 1);
  assert.equal((await site.browser("203.0.113.8").post("/api/login", { login: "watcher_1", password: PASSWORD })).status, 200);
});

// ------------------------------------------------------- the command, the way back

test("the command", async (t) => {
  const old = await rustFolder(t);
  const target = join(tempDir(t), "data");
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", "src/cli.ts", ...args], { encoding: "utf8", env: { ...process.env, SPILLED_DATA_PATH: target, SPILLED_ENV_FILE: "none" } });
  const dry = run("import", old.folder, "--dry-run");
  assert.deepEqual([dry.status, dry.stderr], [0, ""]);
  assert.match(dry.stdout, /Dry run, nothing was changed[^]*accounts +3 +3 +0\n/);
  assert.ok(!existsSync(target));
  assert.match(run("import", old.folder).stdout, /^Imported/);
  assert.match(run("import", old.folder).stdout, /accounts +3 +0 +0\n/);
  assert.equal(run("import", old.folder, "--dryrun").status, 2);
  assert.equal(run("import", tempDir(t)).status, 1);
  assert.equal(run("import", target).status, 1);
  assert.equal(run().status, 2);
  const back = join(tempDir(t), "back");
  assert.match(run("export", back).stdout, /accounts +3\n/);
  assert.equal(run("export", back).status, 1, "never over existing files");
});

test("the export holds what came in", async (t) => {
  const old = await rustFolder(t);
  const [target, back] = [tempDir(t), join(tempDir(t), "back")];
  importInto(target, readRustFolder(old.folder));
  exportTo(target, back);
  const [given, returned] = [readRustFolder(old.folder), readRustFolder(back)];
  assert.deepEqual({ ...returned, time: 0 }, { ...given, time: 0, progress: new Map(given.profiles.map((p) => [p.id, given.progress.get(p.id) ?? []])), lists: new Map(given.profiles.map((p) => [p.id, given.lists.get(p.id) ?? []])) });
});

test("from the real Rust server and back", options, async (t) => {
  const folder = tempDir(t);
  const rust = await rustServer(t, "Movie Home", "http://127.0.0.1:9", folder);
  const ada = rust.browser();
  await ada.post("/api/setup", { login: "ada", password: PASSWORD });
  await ada.post("/api/admin/accounts", { login: "bob", password: PASSWORD });
  const phone = new Authenticator();
  const origin = "http://127.0.0.1";
  assert.equal((await register(ada, phone, origin)).status, 204);
  const [profile] = (await ada.get("/api/profiles")).body;
  await ada.post(`/api/profiles/${profile.id}/progress`, { k: { t: 9.5, d: 100, at: Date.now() - 1000, title: "Žluťoučký" } });
  await ada.send("PUT", `/api/profiles/${profile.id}/list`, [title("one", { favorite: true })]);
  const before = (await ada.get(`/api/profiles/${profile.id}/state`)).body;
  await until(async () => readFileSync(join(folder, "profiles.json"), "utf8").includes("ONE"));
  await rust.stop();

  const target = tempDir(t);
  const { counts, notes } = importInto(target, readRustFolder(folder));
  assert.deepEqual([counts.accounts!.added, counts.passkeys!.added, counts["saved titles"]!.added, counts["watch progress"]!.added], [2, 1, 1, 1], notes.join("\n"));
  const mine = await newServer(t, "x", undefined, target);
  const moved = mine.browser();
  moved.cookies = ada.cookies;
  assert.equal((await moved.get("/api/session")).body.account.login, "ada", "still signed in");
  assert.deepEqual((await moved.get(`/api/profiles/${profile.id}/state`)).body, before);
  const passkey = async (browser: Browser) => {
    phone.counter++;
    const challenge = (await browser.post("/api/passkey/login/options")).body;
    return (await browser.post("/api/passkey/login/verify", phone.get(challenge, origin))).body.login;
  };
  assert.equal(await passkey(mine.browser()), "ada");
  const bob = mine.browser();
  assert.equal((await bob.post("/api/login", { login: "bob", password: PASSWORD })).status, 200);
  await moved.post(`/api/profiles/${profile.id}/progress`, { later: { t: 1, d: 2, at: Date.now() } });
  const after = (await moved.get(`/api/profiles/${profile.id}/state`)).body;
  await mine.stop();

  const back = join(tempDir(t), "back");
  exportTo(target, back);
  const again = await rustServer(t, "x", "http://127.0.0.1:9", back);
  const home = again.browser();
  home.cookies = bob.cookies;
  assert.equal((await home.get("/api/session")).body.account.login, "bob", "a sign-in from the new server");
  home.cookies = ada.cookies;
  assert.deepEqual((await home.get(`/api/profiles/${profile.id}/state`)).body, after);
  assert.equal((await again.browser().post("/api/login", { login: "ada", password: PASSWORD })).status, 200);
  assert.equal(await passkey(again.browser()), "ada");
});

test("the first version's data, compared with the Rust server's own migration", options, (t) => {
  const folder = legacyFolder(t);
  const data = tempDir(t);
  mkdirSync(data, { recursive: true });
  execFileSync(binary!, ["migrate", folder], { env: { SystemRoot: process.env.SystemRoot, SPILLED_DATA_PATH: data, SPILLED_ENV_FILE: "none" } });
  const [theirs, ours] = [readRustFolder(data), readLegacyFolder(folder)];
  assert.deepEqual(ours.accounts, theirs.accounts);
  assert.deepEqual(ours.settings, theirs.settings);
  const sorted = (s: typeof ours) => ({
    profiles: [...s.profiles].sort((a, b) => (a.id < b.id ? -1 : 1)),
    lists: Object.fromEntries(s.lists),
    progress: Object.fromEntries([...s.progress].map(([id, entries]) => [id, Object.fromEntries(entries)])),
  });
  assert.deepEqual(sorted(ours), sorted(theirs));
});
