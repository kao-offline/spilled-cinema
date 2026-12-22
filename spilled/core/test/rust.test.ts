/**
 * Against the real Rust server, both ways round. Runs only when
 * `SPILLED_RUST_SERVER` points at its binary. Everything stays on this
 * computer: the Rust server is always given a hub, since it has one built in.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Browser, PASSWORD } from "./helpers.ts";
import { newServer, options, rustServer, until } from "./rust.ts";

async function useThroughHub(hub: { browser: () => Browser }, login: string, network: string) {
  const browser = hub.browser();
  const wrong = await browser.post("/api/login", { login, password: "wrong password" });
  assert.equal(wrong.status, 401);
  const answer = await browser.post("/api/login", { login, password: PASSWORD });
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  const session = (await browser.get("/api/session")).body;
  assert.deepEqual([session.account.login, session.network], ["bob", network]);
  const [profile] = (await browser.get("/api/profiles")).body;
  await browser.post(`/api/profiles/${profile.id}/progress`, { k: { t: 9, d: 100, at: Date.now() } });
  const item = { provider: "x", kind: "movie", slug: "y", title: "Žluťoučký kůň" };
  assert.ok((await browser.send("PUT", `/api/profiles/${profile.id}/list`, [item])).status < 300);
  const state = (await browser.get(`/api/profiles/${profile.id}/state`)).body;
  assert.equal(state.progress.k.t, 9);
  assert.equal(state.list[0].title, item.title);
  assert.equal((await browser.get("/api/admin/accounts")).status, 403);
  await browser.post("/api/logout");
  assert.equal((await browser.get("/api/session")).body.account, null);
}

async function addPeople(browser: Browser) {
  assert.ok((await browser.post("/api/setup", { login: "ada", password: PASSWORD })).status < 300);
  assert.ok((await browser.post("/api/admin/accounts", { login: "bob", password: PASSWORD })).status < 300);
}

const peers = async (url: string) => ((await (await fetch(`${url}/api/node/peers`)).json()) as any).peers.map((p: any) => p.network);

test("a Rust server in a network led by this one", options, async (t) => {
  const hub = await newServer(t, "Hub");
  await hub.browser().post("/api/setup", { login: "ada", password: PASSWORD });
  const rust = await rustServer(t, "Rusty", hub.url);
  await addPeople(rust.browser());
  await until(async () => (await peers(hub.url)).includes("rusty"));
  await useThroughHub(hub, "bob.rusty", "rusty");
});

test("this server in a network led by a Rust one", options, async (t) => {
  const hub = await rustServer(t, "Hub", "http://127.0.0.1:9");
  await hub.browser().post("/api/setup", { login: "ada", password: PASSWORD });
  const mine = await newServer(t, "Fresh", hub.url);
  await addPeople(mine.browser());
  mine.listening();
  await until(async () => (await peers(hub.url)).includes("fresh"));
  await useThroughHub(hub, "bob.fresh", "fresh");
});
