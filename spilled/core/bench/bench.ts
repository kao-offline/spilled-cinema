/** Times the busiest routes over real HTTP: `npm run bench`. */
import { fork } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { Agent, createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore, createPipeline, toNodeListener } from "../src/index.ts";

type Reply = { status: number; bytes: number; cookie: string; body: string };

if (process.argv[2] === "server") {
  const core = await createCore({ dataPath: process.argv[3]! });
  const server = createServer(toNodeListener(createPipeline({ core })));
  server.listen(0, "127.0.0.1", () => process.send!((server.address() as AddressInfo).port));
  process.on("message", () => process.send!(process.memoryUsage.rss()));
} else {
  const dir = mkdtempSync(join(tmpdir(), "spilled-bench-"));
  const server = fork(import.meta.filename, ["server", dir], { execArgv: process.execArgv });
  const answer = () => new Promise<number>((resolve) => server.once("message", (n) => resolve(n as number)));
  const memory = () => (server.send("memory"), answer());
  const port = await answer();
  const agent = new Agent({ keepAlive: true });
  let cookie = "";
  const send = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    new Promise<Reply>((resolve, reject) => {
      const req = request({ port, host: "127.0.0.1", agent, method, path, headers: { cookie, "content-type": "application/json", ...headers } }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const all = Buffer.concat(chunks);
          resolve({ status: res.statusCode!, bytes: all.length, cookie: res.headers["set-cookie"]?.[0]?.split(";")[0] ?? "", body: all.toString() });
        });
      });
      req.on("error", reject);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  const measure = async (name: string, run: (i: number) => Promise<Reply>, count = 2000) => {
    for (let i = 0; i < Math.min(200, count / 10); i++) await run(i);
    const times: number[] = [];
    let last!: Reply;
    for (let i = 0; i < count; i++) {
      const start = performance.now();
      last = await run(i);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    const at = (p: number) => times[Math.floor(times.length * p)]!.toFixed(2).padStart(7);
    console.log(`${name.padEnd(44)} median ${at(0.5)} ms   p99 ${at(0.99)} ms   ${last.status}, ${last.bytes} bytes`);
  };

  console.log(`Memory when idle: ${(await memory()) / 1048576 | 0} MB`);
  cookie = (await send("POST", "/api/setup", { login: "bench", password: "bench password" })).cookie;
  const id = JSON.parse((await send("GET", "/api/profiles")).body)[0].id as string;
  const entry = (i: number, at: number) => ({ provider: "site", kind: "series", slug: `show-${i % 200}`, code: "s01e01", title: `A show called ${i % 200}`, poster: `https://image.tmdb.org/t/p/w500/${i}.jpg`, label: "S1 E1", episode: "Pilot", t: i, d: 3000, at });
  for (let i = 0; i < 5000; i += 500) {
    await send("POST", `/api/profiles/${id}/progress`, Object.fromEntries(Array.from({ length: 500 }, (_, k) => [`site:series:show-${(i + k) % 200}/s${i + k}`, entry(i + k, 1e12 + i + k)])));
  }
  await send("PUT", `/api/profiles/${id}/list`, Array.from({ length: 200 }, (_, i) => ({ ...entry(i, i), description: "x".repeat(300) })));
  const state = `/api/profiles/${id}/state`;
  const etag = `W/"never"`;
  let tick = 0;
  const save = () => send("POST", `/api/profiles/${id}/progress`, { "site:series:show-1/s1": entry(tick++, Date.now()) });

  await measure("GET /health/live", () => send("GET", "/health/live"));
  await measure("GET /api/session (signed in)", () => send("GET", "/api/session"));
  await measure("GET /api/profiles", () => send("GET", "/api/profiles"));
  await measure("POST progress, one entry", save);
  await measure("GET state, 5000 entries, brotli, unchanged", () => send("GET", state, undefined, { "accept-encoding": "br", "if-none-match": etag }), 500);
  await measure("GET state right after a change, brotli", async () => (await save(), send("GET", state, undefined, { "accept-encoding": "br" })), 100);
  await measure("POST login", () => send("POST", "/api/login", { login: "bench", password: "bench password" }), 20);

  console.log(`Memory after that: ${Math.round((await memory()) / 1048576)} MB`);
  const start = performance.now();
  await Promise.all(
    Array.from({ length: 64 }, async () => {
      for (let i = 0; i < 200; i++) await send("GET", "/api/session");
    }),
  );
  console.log(`64 visitors at once: ${Math.round((64 * 200 * 1000) / (performance.now() - start))} requests a second`);
  await Promise.all(Array.from({ length: 5000 }, () => send("GET", "/api/session")));
  console.log(`Memory after 5000 at once: ${Math.round((await memory()) / 1048576)} MB`);
  await new Promise((resolve) => setTimeout(resolve, 10_000));
  console.log(`Ten seconds later: ${Math.round((await memory()) / 1048576)} MB`);
  server.kill();
  await new Promise((resolve) => server.once("exit", resolve));
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  process.exit();
}
