import assert from "node:assert/strict";
import { test } from "node:test";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { sameTitle } from "../src/profiles.ts";
import type { JsonObject } from "../src/types.ts";
import { type Browser, openSite, withMember, withOwner } from "./helpers.ts";

const entry = (t: number, at?: number) => ({ provider: "site", kind: "series", slug: "silo", code: "s01e01", t, d: 3000, ...(at === undefined ? {} : { at }) });
const KEY = "site:series:silo/s01e01";

async function firstProfile(browser: Browser): Promise<string> {
  return (await browser.get("/api/profiles")).body[0].id;
}

test("the first profile appears on its own", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const [a, b] = await Promise.all([owner.get("/api/profiles"), owner.get("/api/profiles")]);
  assert.deepEqual(a.body, b.body);
  const { id, ...rest } = a.body[0];
  assert.match(id, /^[0-9a-f]{12}$/);
  assert.deepEqual(rest, { name: "Ada L", color: "#d9f680", account: (await owner.get("/api/session")).body.account.id });
});

test("profiles are created and removed within limits", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const first = await firstProfile(owner);
  assert.equal((await owner.send("DELETE", `/api/profiles/${first}`)).status, 400);
  assert.equal((await owner.post("/api/profiles", { name: "  " })).status, 400);
  const kid = await owner.post("/api/profiles", { name: ` ${"K".repeat(40)} ` });
  assert.deepEqual([kid.status, kid.body.name.length, kid.body.color], [201, 30, "#7fd6f6"]);
  const answers = await Promise.all(Array.from({ length: 14 }, (_, i) => owner.post("/api/profiles", { name: `P${i}` })));
  assert.equal(answers.filter((a) => a.status === 201).length, 10);
  await owner.post(`/api/profiles/${first}/progress`, { [KEY]: entry(5) });
  assert.equal((await owner.send("DELETE", `/api/profiles/${first}`)).status, 204);
  assert.equal((await owner.get(`/api/profiles/${first}/state`)).status, 404);
  assert.equal((await owner.get("/api/profiles")).body.length, 11);
});

test("another account's profile can't be read or changed", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const bob = await withMember(site, owner, "bob");
  const mine = await firstProfile(owner);
  await owner.post(`/api/profiles/${mine}/progress`, { [KEY]: entry(100) });
  for (const [method, path, body] of [
    ["GET", "/state"],
    ["POST", "/progress", { [KEY]: entry(1) }],
    ["PUT", "/list", []],
    ["PATCH", "/list", { set: [{ title: "x" }] }],
    ["DELETE", ""],
  ] as [string, string, unknown?][]) {
    assert.equal((await bob.send(method, `/api/profiles/${mine}${path}`, body)).status, 404, `${method} ${path}`);
    assert.equal((await site.browser().send(method, `/api/profiles/${mine}${path}`, body)).status, 401);
  }
  assert.equal((await owner.get(`/api/profiles/${mine}/state`)).body.progress[KEY].t, 100);
});

test("the newest progress wins, whatever order it arrives in", async (t) => {
  const site = await openSite(t);
  const tv = await withOwner(site);
  const id = await firstProfile(tv);
  const phone = site.browser();
  phone.cookies = tv.cookies;
  const now = Date.now();
  const read = async () => (await tv.get(`/api/profiles/${id}/state`)).body.progress[KEY];

  await tv.post(`/api/profiles/${id}/progress`, { [KEY]: entry(900, now - 1000) });
  // The phone was offline and now reports what it saw earlier.
  await phone.post(`/api/profiles/${id}/progress`, { [KEY]: entry(50, now - 60_000), "site:movie:up/movie": entry(7, now) });
  assert.equal((await read()).t, 900);
  assert.equal((await tv.get(`/api/profiles/${id}/state`)).body.progress["site:movie:up/movie"].t, 7);

  // Many writes at once from both devices, shuffled.
  const writes = Array.from({ length: 200 }, (_, i) => i).sort(() => Math.random() - 0.5);
  await Promise.all(writes.map((i) => (i % 2 ? tv : phone).post(`/api/profiles/${id}/progress`, { [KEY]: entry(1000 + i, now - 500 + i) })));
  assert.equal((await read()).t, 1199);
  await site.restart();
  assert.equal((await read()).t, 1199);
});

test("a device with a fast clock doesn't lock the others out", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const id = await firstProfile(owner);
  const path = `/api/profiles/${id}/progress`;
  await owner.post(path, { [KEY]: entry(10, Date.now() + 86_400_000) });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await owner.post(path, { [KEY]: entry(20, Date.now()) });
  const saved = (await owner.get(`/api/profiles/${id}/state`)).body.progress[KEY];
  assert.equal(saved.t, 20);
  assert.ok(saved.at <= Date.now());
});

test("progress limits", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const id = await firstProfile(owner);
  const path = `/api/profiles/${id}/progress`;
  const many = (from: number, count: number, at: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`k${from + i}`, { t: 1, at: at + i }]));
  assert.equal((await owner.post(path, many(0, 501, 1))).status, 400);
  assert.equal((await owner.post(path, { ["x".repeat(301)]: {} })).status, 400);
  assert.equal((await owner.post(path, { odd: 5, "no-time": { t: 3 }, __proto__: null })).status, 204);
  for (let i = 0; i < 11; i++) assert.equal((await owner.post(path, many(i * 500, 500, 1000 + i * 500))).status, 204);
  const { progress } = (await owner.get(`/api/profiles/${id}/state`)).body;
  assert.equal(Object.keys(progress).length, 5000);
  assert.ok(progress["no-time"].at > 1e12, "the newest is kept");
  assert.equal(progress.k0, undefined, "the oldest goes first");
  assert.ok(progress.k5499);
});

test("saved titles: replace, change one, and changes from two devices", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const id = await firstProfile(owner);
  const path = `/api/profiles/${id}/list`;
  const list = async () => (await owner.get(`/api/profiles/${id}/state`)).body.list;
  const silo = { kind: "series", provider: "site", slug: "silo", title: "Silo", favorite: false };
  const up = { kind: "movie", tmdbId: 14160, title: "Up", favorite: false };
  assert.equal((await owner.send("PUT", path, [silo, up, "junk"])).status, 204);
  assert.deepEqual(await list(), [silo, up]);
  assert.equal((await owner.send("PUT", path, { not: "a list" })).status, 422);

  const dune = { kind: "movie", provider: "site", slug: "dune", title: "Dune" };
  await Promise.all([
    owner.send("PATCH", path, { set: [{ kind: "series", provider: "site", slug: "silo", favorite: true }] }),
    owner.send("PATCH", path, { set: [dune] }),
    owner.send("PATCH", path, { remove: [{ kind: "movie", tmdbId: 14160 }] }),
  ]);
  assert.deepEqual(await list(), [dune, { ...silo, favorite: true }]);
  assert.equal((await owner.send("PATCH", path, { set: "x" })).status, 422);
});

test("telling titles apart", () => {
  const a = { kind: "movie", provider: "one", slug: "up", tmdbId: 1 };
  assert.ok(sameTitle(a, { kind: "movie", provider: "one", slug: "up" }));
  assert.ok(sameTitle(a, { kind: "movie", tmdbId: 1 }));
  assert.ok(sameTitle(a, { kind: "movie", provider: "two", slug: "up-2009", tmdbId: 1 }));
  assert.ok(!sameTitle(a, { kind: "series", tmdbId: 1 }));
  assert.ok(!sameTitle(a, { kind: "movie", provider: "one", slug: "up-2", tmdbId: 1 }));
  assert.ok(!sameTitle(a, { kind: "movie", provider: "two", slug: "up" }));
});

test("linking patches titles without undoing newer changes", async (t) => {
  const seen: JsonObject[] = [];
  let during = async () => {};
  const site = await openSite(t, {
    relink: async (items) => {
      seen.push(...items);
      await during();
      return { linked: items.length, updates: items.filter((i) => !i.tmdbId).map((item) => ({ item, patch: { tmdbId: 125988 } })) };
    },
  });
  const owner = await withOwner(site);
  const id = await firstProfile(owner);
  const path = `/api/profiles/${id}/list`;
  await owner.send("PUT", path, [{ kind: "series", provider: "site", slug: "silo", title: "Silo" }]);
  during = async () => {
    await owner.send("PATCH", path, { set: [{ kind: "series", provider: "site", slug: "silo", favorite: true }, { kind: "movie", tmdbId: 5, title: "New" }] });
  };
  const answer = await owner.post("/api/library/link");
  assert.deepEqual([answer.status, answer.body], [200, { linked: 1, updated: 1 }]);
  assert.equal(seen.length, 1);
  assert.deepEqual((await owner.get(`/api/profiles/${id}/state`)).body.list, [
    { kind: "movie", tmdbId: 5, title: "New" },
    { kind: "series", provider: "site", slug: "silo", title: "Silo", favorite: true, tmdbId: 125988 },
  ]);
  await site.restart({ relink: undefined });
  assert.equal((await owner.post("/api/library/link")).status, 503);
});

test("state is compressed, and free when nothing changed", async (t) => {
  const site = await openSite(t);
  const owner = await withOwner(site);
  const id = await firstProfile(owner);
  await owner.post(`/api/profiles/${id}/progress`, Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`k"${i}`, entry(i, 1000 + i)])));
  const plain = await owner.get(`/api/profiles/${id}/state`);
  assert.equal(Object.keys(plain.body.progress).length, 300);
  for (const [name, decode] of [["br", brotliDecompressSync], ["gzip", gunzipSync]] as const) {
    const packed = await owner.raw("GET", `/api/profiles/${id}/state`, undefined, { "accept-encoding": name });
    assert.equal(packed.headers.get("content-encoding"), name);
    const body = Buffer.from(await packed.arrayBuffer());
    assert.deepEqual(JSON.parse(decode(body).toString()), plain.body);
  }
  const etag = plain.headers.get("etag")!;
  assert.equal((await owner.get(`/api/profiles/${id}/state`, { "if-none-match": etag })).status, 304);
  await owner.post(`/api/profiles/${id}/progress`, { new: { t: 1 } });
  const next = await owner.get(`/api/profiles/${id}/state`, { "if-none-match": etag });
  assert.equal(next.status, 200);
  assert.ok(next.body.progress.new);
});
