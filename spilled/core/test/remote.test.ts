import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { lanAddress, same } from "../src/remote.ts";
import { type Browser, cleanup, openSite, withMember, withOwner } from "./helpers.ts";

/** Reads named events from a stream as they arrive. */
class Events {
  #reader: ReadableStreamDefaultReader<Uint8Array>;
  #buffer = "";
  constructor(response: Response) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "text/event-stream");
    this.#reader = response.body!.getReader();
  }
  async next(): Promise<{ name: string; data: any } | null> {
    for (;;) {
      const end = this.#buffer.indexOf("\n\n");
      if (end >= 0) {
        const frame = this.#buffer.slice(0, end);
        this.#buffer = this.#buffer.slice(end + 2);
        const found = /^event: (.*)\ndata: (.*)$/.exec(frame);
        if (found) return { name: found[1]!, data: JSON.parse(found[2]!) };
        continue;
      }
      const { done, value } = await this.#reader.read();
      if (done) return null;
      this.#buffer += Buffer.from(value).toString();
    }
  }
  close = () => this.#reader.cancel();
}

async function pair(tv: Browser) {
  const { body } = await tv.post("/api/remote/session");
  return { token: body.token as string, url: body.url as string, events: new Events(await tv.raw("GET", `/api/remote/events?token=${body.token}`)) };
}

test("commands reach the TV and its state reaches the phone, without asking", async (t) => {
  const site = await openSite(t);
  const tv = await withOwner(site);
  const { token, url, events } = await pair(tv);
  assert.equal(url, `https://cinema.test/remote?token=${token}`);
  const phone = site.browser("198.51.100.20");
  const watching = new Events(await phone.raw("GET", `/api/remote/watch?token=${token}`));
  assert.deepEqual(await watching.next(), { name: "state", data: null });

  const press = (body: object) => phone.post("/api/remote/command", { token, ...body });
  assert.equal((await press({ kind: "action", action: "phone" })).status, 204);
  assert.deepEqual(await events.next(), { name: "phone", data: {} });
  assert.deepEqual((await press({ kind: "action", action: "playPause" })).body, { delivered: true });
  assert.deepEqual(await events.next(), { name: "command", data: { kind: "action", action: "playPause" } });
  await press({ kind: "text", text: "řeka\n\nevent: phone" });
  assert.deepEqual(await events.next(), { name: "command", data: { kind: "text", text: "řeka\n\nevent: phone" } });

  const state = { title: "Silo", episode: "S1 E1", playing: true, time: 5, duration: 3000 };
  assert.equal((await tv.post(`/api/remote/state?token=${token}`, state)).status, 204);
  assert.equal((await tv.post(`/api/remote/state?token=${token}`, state)).status, 204);
  await tv.post(`/api/remote/state?token=${token}`, { ...state, playing: false });
  assert.deepEqual((await watching.next())!.data, state);
  assert.equal((await watching.next())!.data.playing, false, "an unchanged state is not sent twice");
  assert.equal((await phone.get(`/api/remote/state?token=${token}`)).body.title, "Silo");

  await events.close();
  assert.deepEqual((await press({ kind: "action", action: "up" })).body, { delivered: false });
});

test("bad commands and tokens are refused", async (t) => {
  const site = await openSite(t);
  const tv = await withOwner(site);
  const { token } = await pair(tv);
  const phone = site.browser();
  const press = async (body: object) => (await phone.post("/api/remote/command", { token, ...body })).status;
  assert.equal(await press({ kind: "action", action: "selfDestruct" }), 400);
  assert.equal(await press({ kind: "text", text: "" }), 400);
  assert.equal(await press({ kind: "text", text: "x".repeat(201) }), 400);
  assert.equal(await press({ kind: "other" }), 400);
  assert.equal(await press({ kind: "action", action: "up", token: "0".repeat(32) }), 401);
  assert.equal(await press({ kind: "action", action: "up", token: null }), 401);
  for (const path of ["state", "watch"]) {
    assert.equal((await phone.get(`/api/remote/${path}`)).status, 401);
    assert.equal((await phone.get(`/api/remote/${path}?token=${token}0`)).status, 401);
  }
  // Pairing and listening for commands need a sign-in as well.
  assert.equal((await phone.post("/api/remote/session")).status, 401);
  assert.equal((await phone.raw("GET", `/api/remote/events?token=${token}`)).status, 401);
  assert.equal((await tv.get(`/api/remote/session?token=${token}`)).body.token, token);
  assert.equal((await tv.get("/api/remote/session?token=nope")).status, 401);
});

test("a new pairing ends the old one", async (t) => {
  const site = await openSite(t);
  const tv = await withOwner(site);
  const { token, events } = await pair(tv);
  assert.equal((await tv.post("/api/remote/session")).body.token, token);
  const fresh = (await tv.post("/api/remote/session?fresh=1")).body.token;
  assert.notEqual(fresh, token);
  assert.equal(await events.next(), null);
  assert.equal((await site.browser().post("/api/remote/command", { token, kind: "action", action: "up" })).status, 401);
});

test("each account steers only its own TV", async (t) => {
  const site = await openSite(t);
  const ada = await withOwner(site);
  const bob = await withMember(site, ada, "bob");
  const adaTv = await pair(ada);
  const bobTv = await pair(bob);
  assert.notEqual(adaTv.token, bobTv.token);
  await site.browser().post("/api/remote/command", { token: bobTv.token, kind: "action", action: "mute" });
  await site.browser().post("/api/remote/command", { token: adaTv.token, kind: "action", action: "home" });
  assert.equal((await adaTv.events.next())!.data.action, "home");
  assert.equal((await bobTv.events.next())!.data.action, "mute");
});

test("a listener that stops reading is dropped", async (t) => {
  const site = await openSite(t);
  const tv = await withOwner(site);
  const { body } = await tv.post("/api/remote/session");
  await tv.raw("GET", `/api/remote/events?token=${body.token}`);
  const press = () => site.browser().post("/api/remote/command", { token: body.token, kind: "action", action: "up" });
  const answers = [];
  for (let i = 0; i < 80; i++) answers.push((await press()).body.delivered);
  assert.equal(answers[0], true);
  assert.equal(answers.at(-1), false);
});

test("the QR code and the phone page", async (t) => {
  const site = await openSite(t);
  const tv = await withOwner(site);
  const { token } = await pair(tv);
  const qr = await tv.get(`/api/remote/qr.svg?token=${token}`);
  assert.equal(qr.headers.get("content-type"), "image/svg+xml");
  assert.match(qr.body, /^<svg/);
  const page = await site.browser().get("/remote?token=x");
  assert.equal(page.status, 200);
  const script = /<script>([^]*)<\/script>/.exec(page.body)![1]!;
  const hash = createHash("sha256").update(script).digest("base64");
  assert.ok(page.headers.get("content-security-policy")!.includes(`'sha256-${hash}'`), "the page's script may run");
  assert.ok(!/poll|setTimeout\(poll/.test(script));
});

test("on this computer the code points at the network address", async (t) => {
  const site = await openSite(t);
  const tv = await withOwner(site);
  const local = (address: string) => {
    site.core.listening({ address, port: 4321 });
    return tv.post("/api/remote/session", undefined, { host: "localhost:4321" });
  };
  assert.deepEqual([(await local("127.0.0.1")).body.lan, (await local("127.0.0.1")).body.url.startsWith("http://127.0.0.1:4321/")], [false, true]);
  assert.match((await local("192.168.1.5")).body.url, /^http:\/\/192\.168\.1\.5:4321\/remote\?token=/);
  assert.equal(await lanAddress("127.0.0.1"), null);
  assert.equal(await lanAddress("192.168.1.5"), "192.168.1.5");
  assert.ok(same("abc", "abc") && !same("abc", "abd") && !same("abc", "abcd"));
});

test("the infrared receiver check", async (t) => {
  const server = createServer((_, res) => res.end("ok"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanup(t, () => server.close());
  const { port } = server.address() as AddressInfo;
  const site = await openSite(t, { receiver: { url: `http://127.0.0.1:${port}/health`, port } });
  const owner = await withOwner(site);
  const up = (await owner.get("/api/remote/receiver")).body;
  assert.deepEqual([up.port, up.reachable, typeof up.latencyMs], [port, true, "number"]);
  await site.restart({ receiver: { url: "http://127.0.0.1:1/health", port: 1 } });
  assert.deepEqual((await owner.get("/api/remote/receiver")).body, { port: 1, reachable: false, latencyMs: null });
});
