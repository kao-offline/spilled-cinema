/**
 * Against the real Rust server, both ways round. Runs only when
 * `SPILLED_RUST_SERVER` points at its binary. Everything stays on this
 * computer: the Rust server is always given a hub, since it has one built in.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { createCore, createPipeline, toNodeListener } from "../src/index.ts";
import { Browser, cleanup, PASSWORD, tempDir } from "./helpers.ts";

const binary = process.env.SPILLED_RUST_SERVER;
const options = { skip: binary ? false : "SPILLED_RUST_SERVER is not set" };

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** A browser that talks to a real address. */
const browse = (url: string) =>
  new Browser(
    (request) => {
      const { pathname, search } = new URL(request.url);
      const headers = new Headers(request.headers);
      headers.delete("host");
      return request.arrayBuffer().then((body) => fetch(url + pathname + search, { method: request.method, headers, body: body.byteLength ? body : null, redirect: "manual" }));
    },
    "127.0.0.1",
  );

export async function rustServer(t: TestContext, name: string, hub: string, data = tempDir(t)) {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const child = spawn(binary!, [], {
    cwd: data,
    stdio: ["ignore", "ignore", "inherit"],
    env: {
      SystemRoot: process.env.SystemRoot,
      SPILLED_ENV_FILE: "none",
      SPILLED_BIND: `127.0.0.1:${port}`,
      SPILLED_DATA_PATH: data,
      SPILLED_HUB: hub,
      SPILLED_NODE_NAME: name,
      SPILLED_PUBLIC_URL: url,
      SPILLED_ALLOW_PRIVATE_PROXY: "1",
      // Nothing but this computer is reachable.
      HTTP_PROXY: "http://127.0.0.1:9",
      HTTPS_PROXY: "http://127.0.0.1:9",
      NO_PROXY: "127.0.0.1",
    },
  });
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode) return;
    const gone = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await gone;
  };
  cleanup(t, stop);
  await until(async () => (await fetch(`${url}/health/live`)).ok);
  return { url, data, stop, browser: () => browse(url) };
}

async function until(check: () => Promise<boolean>) {
  for (let i = 0; i < 150; i++) {
    if (await check().catch(() => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail("It never happened.");
}

async function newServer(t: TestContext, name: string, hub?: string) {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const core = await createCore({ dataPath: tempDir(t), hub, outbound: { allowPrivate: true }, settings: { name, publicUrl: url } });
  const server = createServer(toNodeListener(createPipeline({ core, services: [] }), { trustedProxies: [] }));
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  cleanup(t, async () => {
    server.closeAllConnections();
    server.close();
    await core.close();
  });
  return { url, browser: () => browse(url), listening: () => core.listening(server.address() as AddressInfo) };
}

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
