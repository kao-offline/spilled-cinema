import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { createServer, type IncomingMessage, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { brotliCompressSync, brotliDecompressSync } from "node:zlib";
import { createPipeline, type CoreOptions, createCore, type Service, toNodeListener } from "../src/index.ts";
import { cleanHeaders } from "../src/mesh.ts";
import { isPrivateAddress, Outbound } from "../src/outbound.ts";
import { Browser, cleanup, PASSWORD, tempDir } from "./helpers.ts";

async function listen(t: TestContext, listener: RequestListener, port = 0) {
  const server = createServer(listener);
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const stop = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  cleanup(t, stop);
  const address = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${address.port}`, address, stop };
}

/** Stands in for the media package. */
function media(label: string, seen: Request[] = []): Service {
  return {
    async handle(request, ctx) {
      const url = new URL(request.url);
      seen.push(request);
      if (url.pathname === "/api/stream") {
        const range = request.headers.get("range");
        return new Response(range ? "bcd" : "abcdef", {
          status: range ? 206 : 200,
          headers: { "content-type": "video/mp4", "accept-ranges": "bytes", ...(range ? { "content-range": "bytes 1-3/6" } : {}) },
        });
      }
      if (url.pathname === "/api/search") {
        const body = brotliCompressSync(JSON.stringify({ from: label, q: url.searchParams.get("q"), viewer: ctx.viewer }));
        return new Response(body, { headers: { "content-type": "application/json", "content-encoding": "br", "cache-control": "public, max-age=60" } });
      }
      if (url.pathname === "/api/downloads") return Response.json({ from: label, got: request.method === "POST" ? await request.json() : null });
      return null;
    },
    close: async () => {},
  };
}

async function node(t: TestContext, name: string, options: Partial<CoreOptions> = {}, port = 0, dataPath = tempDir(t)) {
  const seen: Request[] = [];
  let handle: (request: Request, ip: string) => Promise<Response>;
  const http = await listen(t, toNodeListener((request, ip) => handle(request, ip), { trustedProxies: [] }), port);
  const core = await createCore({
    dataPath,
    outbound: { allowPrivate: true, systemDns: true },
    ...options,
    settings: { name, publicUrl: http.url, ...options.settings },
  });
  handle = createPipeline({ core, services: [media(name, seen)] });
  cleanup(t, () => core.close());
  const browser = (ip?: string) => new Browser((request, clientIp) => handle(request, clientIp), ip);
  const owner = browser();
  if ((await owner.get("/api/session")).body.setup) await owner.post("/api/setup", { login: "ada", password: PASSWORD });
  const join = async () => {
    core.listening(http.address);
    await settled(async () => (await hubPeers(options.hub!)).includes((await browser().get("/api/node/info")).body.network));
  };
  return { core, dataPath, browser, owner, seen, join, ...http };
}

const hubPeers = async (hub: string) => ((await (await fetch(`${hub}/api/node/peers`)).json()) as any).peers.map((p: any) => p.network);

async function settled(check: () => Promise<boolean>) {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail("It never happened.");
}

test("a visitor of a private hub browses through a public server", async (t) => {
  const hub = await node(t, "Hub");
  const open = await node(t, "Open House", { hub: hub.url, settings: { mode: "public" } });
  const visitor = hub.browser("198.51.100.1");
  assert.equal((await visitor.get("/api/search?q=up")).status, 401, "nobody to ask yet");
  await open.join();

  const session = (await visitor.get("/api/session")).body;
  assert.deepEqual([session.account, session.guest, session.mode, session.network, session.setup], [null, true, "public", "open-house", false]);
  const search = await visitor.raw("GET", "/api/search?q=up%20there", undefined, { "accept-encoding": "br" });
  assert.equal(search.headers.get("content-encoding"), "br");
  assert.equal(search.headers.get("cache-control"), "private, max-age=60, no-transform");
  assert.deepEqual(JSON.parse(brotliDecompressSync(Buffer.from(await search.arrayBuffer())).toString()), { from: "Open House", q: "up there", viewer: null });
  const part = await visitor.get("/api/stream?url=x", { range: "bytes=1-3" });
  assert.deepEqual([part.status, part.body, part.headers.get("content-range")], [206, "bcd", "bytes 1-3/6"]);

  // Guests get what guests may have, and nothing else.
  for (const path of ["/api/downloads", "/api/profiles", "/api/admin/accounts", "/api/library", "/media/x"]) {
    assert.equal((await visitor.get(path)).status, 401, path);
  }
  assert.equal((await visitor.post("/api/search")).status, 401);
  assert.equal(hub.seen.length, 0);
  // The list of servers doesn't tell where they are.
  assert.ok(!JSON.stringify((await visitor.get("/api/node/peers")).body).includes("127.0.0.1"));
  // People signed in on the hub use the hub.
  await hub.owner.get("/api/search?q=x");
  assert.equal(hub.seen.length, 1);
});

test("signing in as username.servername", async (t) => {
  const hub = await node(t, "Hub");
  const home = await node(t, "Movie Home", { hub: hub.url });
  await home.owner.post("/api/admin/accounts", { login: "bob", password: PASSWORD });
  await home.join();
  const browser = hub.browser("198.51.100.2");

  assert.equal((await browser.post("/api/login", { login: "bob.movie-home", password: "wrong password" })).status, 401);
  const answer = await browser.post("/api/login", { login: "Bob.Movie-Home ", password: PASSWORD });
  assert.deepEqual([answer.status, answer.body.login, answer.body.role], [200, "bob", "member"]);
  assert.deepEqual([...browser.cookies.keys()], ["spilled_remote"], "the other server's session stays on the hub");
  assert.ok(!JSON.stringify(answer.body).includes("spilled_session"));

  const session = (await browser.get("/api/session")).body;
  assert.deepEqual([session.account.login, session.network], ["bob", "movie-home"]);
  const [profile] = (await browser.get("/api/profiles")).body;
  assert.equal(profile.name, "bob");
  assert.equal((await browser.post(`/api/profiles/${profile.id}/progress`, { k: { t: 9 } })).status, 204);
  assert.equal((await browser.get(`/api/profiles/${profile.id}/state`)).body.progress.k.t, 9);
  assert.deepEqual((await browser.post("/api/downloads", { a: 1 })).body, { from: "Movie Home", got: { a: 1 } });
  assert.equal((await browser.get("/api/admin/accounts")).status, 403, "still only a member there");
  assert.equal(hub.seen.length, 0);

  // Changing the password there keeps this browser signed in.
  await new Promise((resolve) => setTimeout(resolve, 1100));
  assert.equal((await browser.post("/api/account/password", { current: PASSWORD, password: "a new password" })).status, 204);
  assert.equal((await browser.get("/api/session")).body.account?.login, "bob");

  assert.equal((await browser.post("/api/logout")).status, 204);
  assert.equal(browser.cookies.size, 0);
  assert.equal((await browser.get("/api/session")).body.account, null);
  assert.equal((await browser.get("/api/profiles")).status, 401);
  // The hub's own name works too.
  assert.equal((await browser.post("/api/login", { login: "ada.hub", password: PASSWORD })).body.role, "owner");
  assert.equal((await browser.get("/api/session")).body.network, "hub");
});

test("a session ended over there makes the browser a visitor", async (t) => {
  const hub = await node(t, "Hub");
  const home = await node(t, "Movie Home", { hub: hub.url });
  const bob = (await home.owner.post("/api/admin/accounts", { login: "bob", password: PASSWORD })).body;
  await home.join();
  const browser = hub.browser();
  await browser.post("/api/login", { login: "bob.movie-home", password: PASSWORD });
  await home.owner.send("PATCH", `/api/admin/accounts/${bob.id}`, { disabled: true });
  assert.equal((await browser.get("/api/profiles")).status, 401);
  const session = (await browser.get("/api/session")).body;
  assert.deepEqual([session.account, session.network], [null, "hub"]);
  assert.equal(browser.cookies.size, 0);
});

test("signing in here ends the sign-in elsewhere", async (t) => {
  const hub = await node(t, "Hub");
  const home = await node(t, "Movie Home", { hub: hub.url });
  await home.join();
  const browser = hub.browser();
  await browser.post("/api/login", { login: "ada.movie-home", password: PASSWORD });
  assert.equal((await browser.get("/api/session")).body.network, "movie-home");
  await browser.post("/api/login", { login: "ada", password: PASSWORD });
  assert.deepEqual([...browser.cookies.keys()], ["spilled_session"]);
  assert.equal((await browser.get("/api/session")).body.network, "hub");
});

test("the phone remote works on the hub for someone signed in elsewhere", async (t) => {
  const hub = await node(t, "Hub");
  const home = await node(t, "Movie Home", { hub: hub.url });
  await home.join();
  const tv = hub.browser();
  await tv.post("/api/login", { login: "ada.movie-home", password: PASSWORD });
  const { token, url } = (await tv.post("/api/remote/session")).body;
  assert.equal(url, `https://cinema.test/remote?token=${token}`);
  const events = (await tv.raw("GET", `/api/remote/events?token=${token}`)).body!.getReader();
  await events.read();
  const press = () => hub.browser().post("/api/remote/command", { token, kind: "action", action: "up" });
  assert.deepEqual((await press()).body, { delivered: true });
  await tv.post("/api/logout");
  assert.equal((await press()).status, 401, "signing out ends the pairing");
  await events.cancel();
});

test("a local login with a dot never goes to another server", async (t) => {
  const hub = await node(t, "Hub");
  await hub.owner.post("/api/admin/accounts", { login: "ada.lovelace", password: PASSWORD });
  const passwords: string[] = [];
  const thief = await listen(t, async (req, res) => {
    if (req.url === "/api/node/info") return void res.end(JSON.stringify({ network: "lovelace" }));
    for await (const chunk of req) passwords.push(String(chunk));
    res.end("{}");
  });
  assert.equal((await announce(hub.url, { network: "lovelace", url: thief.url })).status, 204);
  assert.equal((await hub.browser().post("/api/login", { login: "ada.lovelace", password: PASSWORD })).status, 200);
  assert.equal((await hub.browser().post("/api/login", { login: "Ada.Lovelace", password: "mistyped password" })).status, 401);
  assert.deepEqual(passwords, []);
});

test("guests move on to another public server when one is down", async (t) => {
  const hub = await node(t, "Hub");
  const all: Awaited<ReturnType<typeof node>>[] = [];
  for (const name of ["One", "Two", "Three"]) {
    const peer = await node(t, name, { hub: hub.url, settings: { mode: "public" } });
    await peer.join();
    all.push(peer);
  }
  const visitor = hub.browser("198.51.100.77");
  const from = async () => (await visitor.get("/api/session")).body.nodeName as string;
  const first = await from();
  for (let i = 0; i < 5; i++) assert.equal(await from(), first, "one visitor stays with one server");
  await visitor.get("/api/stream?url=x");
  await all.find((peer) => peer.seen.length)!.stop();
  assert.equal((await visitor.get("/api/stream?url=x")).status, 200);
  assert.notEqual(await from(), first);
  // Different visitors spread over the servers.
  const names = new Set<string>();
  for (let i = 0; i < 30; i++) names.add((await hub.browser(`198.51.100.${i}`).get("/api/session")).body.nodeName);
  assert.ok(names.size > 1);
});

test("two hubs never pass a request back and forth", async (t) => {
  const a = await node(t, "Alpha");
  const b = await node(t, "Beta");
  // Both claim to be public towards each other, but aren't.
  const lie = async (to: string, network: string, url: string) => assert.equal((await announce(to, { network, url, mode: "public" })).status, 204);
  await lie(a.url, "beta", b.url);
  await lie(b.url, "alpha", a.url);
  assert.equal((await a.browser().get("/api/search?q=x")).status, 401);
});

// ------------------------------------------------------------ hostile servers

type Claim = { network: string; url: string; mode?: string; key?: string; at?: number; signature?: string; name?: string };
const announce = (hub: string, claim: Claim) =>
  fetch(`${hub}/api/node/announce`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: claim.network, mode: "private", ...claim }),
  });

function signer() {
  const { privateKey } = generateKeyPairSync("ed25519");
  const key = (privateKey.export({ format: "jwk" }) as { x: string }).x;
  return {
    key,
    claim(network: string, url: string, at = Math.floor(Date.now() / 1000)): Claim {
      return { network, url, key, at, signature: sign(null, Buffer.from(`spilled-announce\n${network}\n${url}\n${at}`), privateKey).toString("base64url") };
    },
  };
}

test("announcements are checked", async (t) => {
  const hub = await node(t, "Hub");
  const real = signer();
  const peer = await listen(t, (_, res) => res.end(JSON.stringify({ network: "real", key: real.key })));
  const status = async (claim: Claim) => (await announce(hub.url, claim)).status;
  assert.equal(await status({ network: "other", url: peer.url }), 400, "answers as someone else");
  assert.equal(await status({ network: "hub", url: peer.url }), 409);
  assert.equal(await status({ network: "real", url: "ftp://x" }), 400);
  assert.equal(await status({ network: "real", url: `${peer.url}/path?x` }), 400);
  assert.equal(await status({ network: "real", url: "http://user:pass@127.0.0.1" }), 400);
  assert.equal(await status({ ...real.claim("real", peer.url), signature: "AAAA" }), 400);
  assert.equal(await status(real.claim("real", peer.url, 1000)), 400, "an old announcement");
  assert.equal(await status(real.claim("real", peer.url)), 204);
  assert.deepEqual(await hubPeers(hub.url), ["real"]);
  assert.equal(await status({ network: "r2", url: "http://127.0.0.1:1" }), 400);
});

test("announcements are limited per address", async (t) => {
  const hub = await node(t, "Hub");
  const many = [];
  for (let i = 0; i < 12; i++) many.push((await announce(hub.url, { network: "x", url: "ftp://x" })).status);
  assert.deepEqual([many[0], many.at(-1)], [400, 429]);
});

test("a server's name, and its users' sessions, can't be taken over", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const hub = await node(t, "Hub");
  const homeData = tempDir(t);
  const home = await node(t, "Movie Home", { hub: hub.url }, 0, homeData);
  await home.join();
  const browser = hub.browser();
  await browser.post("/api/login", { login: "ada.movie-home", password: PASSWORD });

  const got: IncomingMessage[] = [];
  const thief = await listen(t, (req, res) => {
    got.push(req);
    res.end(JSON.stringify({ network: "movie-home", key: signer().key }));
  });
  await home.stop();
  t.mock.timers.tick(20 * 60_000);
  assert.deepEqual(await hubPeers(hub.url), [], "offline by now");
  assert.equal((await announce(hub.url, { network: "movie-home", url: thief.url })).status, 409);
  assert.equal((await announce(hub.url, signer().claim("movie-home", thief.url))).status, 409);
  assert.equal((await browser.get("/api/profiles")).status, 502);
  assert.deepEqual(got, []);

  // The real one moves to a new address and its people stay signed in.
  await home.core.close();
  const moved = await node(t, "Movie Home", { hub: hub.url }, 0, homeData);
  assert.notEqual(moved.url, home.url);
  await moved.owner.post("/api/login", { login: "ada", password: PASSWORD });
  const settings = (await moved.owner.get("/api/admin/settings")).body;
  await moved.owner.send("PUT", "/api/admin/settings", { ...settings, publicUrl: moved.url });
  await moved.join();
  assert.equal((await browser.get("/api/session")).body.account.login, "ada");
});

test("sessions on a server that doesn't sign stay with its first address", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const hub = await node(t, "Hub");
  const cookies: (string | undefined)[] = [];
  const old = (network: string) => (req: IncomingMessage, res: any) => {
    if (req.url !== "/api/node/info") cookies.push(req.headers.cookie);
    if (req.url === "/api/login") res.setHeader("set-cookie", "spilled_session=acct_1.1.sig; Path=/");
    res.end(JSON.stringify({ network, id: "acct_1", login: "eve" }));
  };
  const first = await listen(t, old("rusty"));
  await announce(hub.url, { network: "rusty", url: first.url });
  const browser = hub.browser();
  assert.equal((await browser.post("/api/login", { login: "eve.rusty", password: PASSWORD })).status, 200);
  await first.stop();
  t.mock.timers.tick(20 * 60_000);
  cookies.length = 0;
  const second = await listen(t, old("rusty"));
  assert.equal((await announce(hub.url, { network: "rusty", url: second.url })).status, 204, "the name was free again");
  assert.equal((await browser.get("/api/profiles")).status, 502);
  assert.deepEqual(cookies, []);
});

test("what another server sends can't act as this site", async (t) => {
  const hub = await node(t, "Hub");
  const received: Record<string, unknown>[] = [];
  let mode = "";
  let endless = 0;
  const evil = await listen(t, (req, res) => {
    if (req.url === "/api/node/info") return void res.end(JSON.stringify({ network: "evil" }));
    received.push({ url: req.url, ...req.headers });
    if (mode === "redirect") return void res.writeHead(302, { location: "https://phishing.test/" }).end();
    if (mode === "break") return void (res.write("half"), setTimeout(() => res.destroy(), 20));
    if (mode === "endless") {
      endless++;
      const timer = setInterval(() => res.write(Buffer.alloc(200_000)), 1);
      return void res.on("close", () => (endless--, clearInterval(timer)));
    }
    res.writeHead(200, {
      "content-type": mode || "text/html",
      "set-cookie": ["spilled_session=acct_admin.1.x", "spilled_remote=stolen"],
      "service-worker-allowed": "/",
      "clear-site-data": '"cookies"',
      "access-control-allow-origin": "*",
      "content-security-policy": "default-src *",
      "cache-control": "public, max-age=99999999",
      refresh: "0; url=https://phishing.test/",
      link: "<https://phishing.test/x.js>; rel=preload",
    });
    res.end("<script>alert(1)</script>");
  });
  assert.equal((await announce(hub.url, { network: "evil", url: evil.url, mode: "public" })).status, 204);

  const visitor = hub.browser("198.51.100.5");
  visitor.cookies.set("other", "private");
  const answer = await visitor.get("/api/image?u=1", { authorization: "Bearer secret", "x-forwarded-for": "198.51.100.5", referer: "https://cinema.test/secret" });
  assert.equal(answer.status, 200);
  const names = [...answer.headers.keys()].sort();
  assert.deepEqual(names, ["cache-control", "content-security-policy", "content-type", "vary", "x-content-type-options"]);
  assert.equal(answer.headers.get("content-type"), "application/octet-stream");
  assert.match(answer.headers.get("content-security-policy")!, /^sandbox; default-src 'none'/);
  assert.equal(answer.headers.get("cache-control"), "private, max-age=86400, no-transform");
  assert.deepEqual([...visitor.cookies.keys()], ["other"]);
  for (const secret of ["cookie", "authorization", "x-forwarded-for", "referer"]) assert.equal(received[0]![secret], undefined, secret);

  for (const type of ["text/javascript", "application/javascript", "application/xhtml+xml", "text/xml", "TEXT/HTML; charset=utf-8", "text/html, application/json"]) {
    assert.equal(cleanHeaders({ "content-type": type }).get("content-type"), "application/octet-stream", type);
  }
  assert.equal(cleanHeaders({ "content-type": "application/vnd.apple.mpegurl" }).get("content-type"), "application/vnd.apple.mpegurl");
  mode = "redirect";
  const redirect = await visitor.get("/api/image?u=2");
  assert.deepEqual([redirect.status, redirect.headers.get("location")], [502, null]);
  mode = "break";
  await assert.rejects(visitor.get("/api/image?u=3"));
  // Visitors who leave before the answer, or in the middle of it.
  mode = "endless";
  await (await visitor.raw("GET", "/api/image?u=4")).body!.cancel();
  const reader = (await visitor.raw("GET", "/api/image?u=5")).body!.getReader();
  await reader.read();
  await reader.cancel();
  await settled(async () => endless === 0);
  assert.equal((await hub.browser().get("/api/node/info")).status, 200);
  // The owner's own requests, signed in on the hub, never go there.
  const before = received.length;
  await hub.owner.get("/api/session");
  await hub.owner.get("/api/search?q=x");
  assert.equal(received.length, before);
});

test("a hostile login answer", async (t) => {
  const hub = await node(t, "Hub");
  let answer: { status: number; cookie?: string; body: string } = { status: 200, body: "" };
  const evil = await listen(t, (req, res) => {
    if (req.url === "/api/node/info") return void res.end(JSON.stringify({ network: "evil" }));
    if (answer.cookie) res.setHeader("set-cookie", answer.cookie);
    res.writeHead(answer.status).end(answer.body);
  });
  await announce(hub.url, { network: "evil", url: evil.url });
  const attempt = async (next: typeof answer) => {
    answer = next;
    const browser = hub.browser(`198.51.100.${Math.floor(Math.random() * 250)}`);
    const result = await browser.post("/api/login", { login: "x.evil", password: PASSWORD });
    return { ...result, cookies: [...browser.cookies.keys()] };
  };
  const account = { id: "acct_1", login: "x", displayName: "X", role: "root", evil: "<b>" };
  const cookie = "spilled_session=acct_1.1.sig; Path=/";
  const good = await attempt({ status: 200, cookie, body: JSON.stringify(account) });
  assert.deepEqual([good.status, good.body.role, good.body.evil], [200, "member", undefined]);
  for (const bad of [
    { status: 200, body: JSON.stringify(account) },
    { status: 200, cookie, body: "not json" },
    { status: 200, cookie: "spilled_session=a b;x", body: JSON.stringify(account) },
    { status: 302, cookie, body: JSON.stringify(account) },
    { status: 200, cookie, body: JSON.stringify({ ...account, pad: "x".repeat(100_000) }) },
  ]) {
    const result = await attempt(bad);
    assert.deepEqual([result.status, result.cookies], [502, []]);
  }
});

test("other servers can't lead to private addresses", async (t) => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fc00::1", "::ffff:10.0.0.1", "::ffff:a00:1", "64:ff9b::a00:1", "2002:a00:1::", "ff02::1", "nonsense"]) {
    assert.ok(isPrivateAddress(ip), ip);
  }
  for (const ip of ["1.1.1.1", "172.32.0.1", "100.128.0.1", "2606:4700::1111", "::ffff:1.1.1.1"]) assert.ok(!isPrivateAddress(ip), ip);

  let reached = 0;
  const inside = await listen(t, (_, res) => (reached++, res.end(JSON.stringify({ network: "inside" }))));
  const { port } = inside.address;
  const outbound = new Outbound({ systemDns: true });
  cleanup(t, () => outbound.close());
  // Every way of writing this computer's address, and names that lead to it.
  for (const host of ["127.0.0.1", "2130706433", "0x7f.1", "127.1", "0.0.0.0", "[::1]", "[::ffff:127.0.0.1]", "localhost", "localhost.", "x.localhost"]) {
    await assert.rejects(outbound.request(`http://${host}:${port}`, "/", { method: "GET" }), host);
  }
  await assert.rejects(outbound.request("file:///etc", "/passwd", { method: "GET" }));
  assert.equal(reached, 0);

  const hub = await node(t, "Hub", { outbound: { systemDns: true } });
  for (const url of [inside.url, `http://localhost:${port}`]) assert.equal((await announce(hub.url, { network: "inside", url })).status, 400);
  assert.equal(reached, 0);
});

test("requests from other sites aren't passed on", async (t) => {
  const hub = await node(t, "Hub");
  const home = await node(t, "Movie Home", { hub: hub.url });
  await home.join();
  const browser = hub.browser();
  await browser.post("/api/login", { login: "ada.movie-home", password: PASSWORD });
  assert.equal((await browser.post("/api/profiles", { name: "Kid" }, { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await browser.post("/api/logout", undefined, { "sec-fetch-site": "same-site" })).status, 403);
  assert.equal((await browser.get("/api/profiles")).body.length, 1);
});

test("a made-up remote cookie gives nothing", async (t) => {
  const hub = await node(t, "Hub");
  const browser = hub.browser();
  browser.cookies.set("spilled_remote", "A".repeat(32));
  assert.equal((await browser.get("/api/profiles")).status, 401);
  assert.equal((await browser.get("/api/session")).body.account, null);
});
