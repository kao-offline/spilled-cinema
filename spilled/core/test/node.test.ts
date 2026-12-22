import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { Agent, createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { connect } from "node:net";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { readBody } from "../src/http.ts";
import { clientIpReader, loadEnvFiles, optionsFromEnv, toNodeListener } from "../src/index.ts";
import { cleanup, tempDir } from "./helpers.ts";

async function serve(t: TestContext, fetch: (request: Request, ip: string) => Promise<Response>): Promise<number> {
  const server = createServer(toNodeListener(fetch, { trustedProxies: [] }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanup(t, () => {
    server.closeAllConnections();
    server.close();
  });
  return (server.address() as AddressInfo).port;
}

test("forwarded addresses only count behind a trusted proxy", () => {
  const read = clientIpReader(["10.0.0.0/8", "::1"]);
  const from = (headers: Record<string, string>) => new Headers(headers);
  assert.equal(read("203.0.113.5", from({ "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "1.2.3.4" })), "203.0.113.5");
  assert.equal(read("::ffff:10.0.0.2", from({ "cf-connecting-ip": "1.2.3.4" })), "1.2.3.4");
  assert.equal(read("::1", from({ "x-forwarded-for": "9.9.9.9, 1.2.3.4, 10.0.0.3" })), "1.2.3.4");
  assert.equal(read("10.0.0.2", from({ "x-forwarded-for": "1.2.3.4, junk" })), "10.0.0.2");
  assert.equal(read("10.0.0.2", from({})), "10.0.0.2");
  assert.throws(() => clientIpReader(["not-an-ip"]));
});

test("bodies, cookies and methods survive the trip through Node", async (t) => {
  const port = await serve(t, async (req, ip) => {
    const headers = new Headers([["set-cookie", "a=1"], ["set-cookie", "b=2"]]);
    return Response.json({ method: req.method, url: req.url, body: await req.text(), ip }, { headers });
  });
  const answer = await fetch(`http://127.0.0.1:${port}//api/x?y=%20`, { method: "POST", body: "hello" });
  assert.deepEqual(await answer.json(), { method: "POST", url: `http://127.0.0.1:${port}//api/x?y=%20`, body: "hello", ip: "127.0.0.1" });
  assert.deepEqual(answer.headers.getSetCookie(), ["a=1", "b=2"]);
  const head = await fetch(`http://127.0.0.1:${port}/`, { method: "HEAD" });
  assert.equal(head.status, 200);
});

test("odd requests are refused and don't stop the server", async (t) => {
  const port = await serve(t, async () => new Response("ok"));
  const raw = (text: string) =>
    new Promise<string>((resolve, reject) => {
      let answer = "";
      const socket = connect(port, "127.0.0.1", () => socket.write(text));
      socket.on("data", (chunk) => (answer += chunk)).on("end", () => resolve(answer)).on("error", reject);
    });
  const status = async (line: string, host = "x") => Number((await raw(`${line} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`)).split(" ")[1]);
  assert.equal(await status("GET http://evil.test/api/admin/accounts"), 400);
  assert.equal(await status("GET /", "evil.test/api"), 400);
  assert.equal(await status("TRACE /"), 400);
  assert.equal(await status("GET /"), 200);
});

test("a visitor who leaves stops the work", async (t) => {
  let aborted!: () => void;
  const stopped = new Promise<void>((resolve) => (aborted = resolve));
  let cancelled = false;
  const port = await serve(t, async (req) => {
    req.signal.addEventListener("abort", aborted);
    return new Response(
      new ReadableStream({
        pull: (c) => c.enqueue(new Uint8Array(65536)),
        cancel: () => void (cancelled = true),
      }),
    );
  });
  await new Promise<void>((resolve) => {
    const req = request({ port, host: "127.0.0.1" }, (res) => res.once("data", () => (req.destroy(), resolve())));
    req.on("error", () => {});
    req.end();
  });
  await stopped;
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(cancelled, true);
});

test("an answer that breaks off is cut, not finished", async (t) => {
  const port = await serve(t, async () => {
    let sent = false;
    return new Response(
      new ReadableStream({
        pull(c) {
          if (sent) c.error(new Error("upstream broke"));
          else c.enqueue(new Uint8Array(10));
          sent = true;
        },
      }),
    );
  });
  await assert.rejects(async () => (await fetch(`http://127.0.0.1:${port}/`)).arrayBuffer());
});

test("uploads nobody wants are dropped, and the connection stays usable", async (t) => {
  const port = await serve(t, async (req) => {
    if (req.url.endsWith("/unread")) return new Response("no", { status: 401 });
    return readBody(req, 100_000).then(
      (body) => new Response(String(body.length)),
      () => new Response("too large", { status: 413 }),
    );
  });
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  cleanup(t, () => agent.destroy());
  const send = (path: string, chunks: number) =>
    new Promise<[number, string]>((resolve, reject) => {
      const req = request({ port, host: "127.0.0.1", path, method: "POST", agent }, (res) => {
        let text = "";
        res.on("data", (chunk) => (text += chunk)).on("end", () => resolve([res.statusCode!, text]));
      });
      req.on("error", reject);
      // No length up front, and more on the way after the answer is decided.
      const next = (left: number) => (left ? req.write(Buffer.alloc(40_000), () => setTimeout(next, 5, left - 1)) : req.end());
      next(chunks);
    });
  assert.deepEqual(await send("/", 2), [200, "80000"]);
  assert.deepEqual(await send("/", 20), [413, "too large"]);
  assert.deepEqual(await send("/unread", 20), [401, "no"]);
  assert.deepEqual(await send("/", 1), [200, "40000"]);
});

test("settings from the environment and its files", (t) => {
  const dir = tempDir(t);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".env.local"), '# note\nexport SPILLED_NODE_NAME="Movie Night"\nSPILLED_NODE_MODE=public\r\nSPILLED_DATA_PATH=kept\n');
  writeFileSync(join(dir, ".env"), "SPILLED_NODE_NAME=ignored\nSPILLED_PASSWORD='a=b'\n");
  const env: Record<string, string | undefined> = { SPILLED_DATA_PATH: "already" };
  loadEnvFiles(env, dir);
  const options = optionsFromEnv(env);
  assert.deepEqual(options, {
    hub: undefined,
    tunnel: undefined,
    outbound: { allowPrivate: false, systemDns: false },
    dataPath: "already",
    settings: { mode: "public", name: "Movie Night" },
    adminPassword: "a=b",
    verifier: undefined,
    receiver: { url: "http://127.0.0.1:8765/health", port: 8765 },
  });
});
