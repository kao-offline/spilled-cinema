import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { Cache, Flights } from "../src/cache.ts";
import { parseRange, toWebVtt } from "../src/files.ts";
import { fileId } from "../src/library.ts";
import { parseName } from "../src/names.ts";
import { isPrivateAddress, Outbound } from "../src/outbound.ts";
import { fold, searchScore, sha256, slugOf, subtitleLabel } from "../src/text.ts";
import { image, itemsOf, pick, yearOf } from "../src/tmdb.ts";

// ---------------------------------------------------- from the Rust server's tests

test("ids in the media folder match earlier versions", () => {
  assert.equal(fileId("", "Night Train.mp4"), sha256("Night Train.mp4"));
  assert.notEqual(fileId("vault", "Night Train.mp4"), fileId("", "Night Train.mp4"));
  assert.equal(fileId("vault", "a/b.mp4"), fileId("vault", "a\\b.mp4"));
});

test("scores search matches", () => {
  assert.equal(searchScore("the office", ["The Office"]), 1000);
  assert.ok(searchScore("kancl", ["The Office", "Kancl"]) !== null);
  assert.equal(searchScore("matrix", ["The Office"]), null);
  assert.ok(searchScore("perni tata", ["Perníkový táta"]) !== null);
});

test("blocks private addresses", () => {
  for (const ip of ["127.0.0.1", "10.0.0.1", "192.168.1.1", "172.16.0.1", "169.254.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fc00::1", "fe80::1", "ff02::1", "::ffff:10.0.0.1", "2002:a00:1::", "junk"]) {
    assert.ok(isPrivateAddress(ip), ip);
  }
  for (const ip of ["1.1.1.1", "172.32.0.1", "2606:4700::1111", "::ffff:1.1.1.1"]) assert.ok(!isPrivateAddress(ip), ip);
});

test("converts SRT and keeps WebVTT", () => {
  const srt = "\ufeff1\r\n00:00:01,000 --> 00:00:02,500\r\nHello, 12:30,500 world\r\n";
  assert.equal(toWebVtt(srt), "WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500\nHello, 12:30,500 world\n");
  const vtt = "WEBVTT\n\n00:01.000 --> 00:02.000\nHi";
  assert.equal(toWebVtt(vtt), vtt);
  assert.equal(toWebVtt("<html>blocked</html>"), null);
});

test("builds image addresses and years", () => {
  assert.equal(image("/a.jpg", "w342"), "https://image.tmdb.org/t/p/w342/a.jpg");
  assert.equal(image(null, "w342"), undefined);
  assert.equal(yearOf({ first_air_date: "2005-03-24" }), "2005");
  assert.equal(yearOf({ release_date: "" }), undefined);
});

test("maps TMDB lists to cards that are out and have a poster", () => {
  const results = [
    { id: 1, media_type: "tv", name: "Show", poster_path: "/p.jpg", first_air_date: "2020-01-01" },
    { id: 2, media_type: "person", name: "Someone", poster_path: "/x.jpg" },
    { id: 3, media_type: "movie", title: "No poster", release_date: "2020-01-01" },
    { id: 4, media_type: "movie", title: "Next year", poster_path: "/n.jpg", release_date: "2027-01-01" },
  ];
  const items = itemsOf({ results }, "2026-12-22");
  assert.deepEqual(items.map((i) => [i.tmdbId, i.kind, i.year]), [[1, "series", "2020"]]);
});

// ---------------------------------------------------- names

test("reads episodes and films from file names", () => {
  const cases: [string, Partial<ReturnType<typeof parseName>>][] = [
    // As the vault names them.
    ["Series/The Office/Season 02/The Office - S02E03 - The Fire.mp4", { kind: "series", title: "The Office", season: 2, episodes: [3], episodeTitle: "The Fire" }],
    ["Films/Heat (1995)/Heat (1995).mp4", { kind: "movie", title: "Heat", year: "1995", episodes: [] }],
    ["The.Office.US.S01E01-E02.1080p.WEB-DL.x264.mp4", { kind: "series", title: "The Office US", season: 1, episodes: [1, 2], height: 1080, episodeTitle: undefined }],
    ["Dark (2017)\\Season 1\\03 - Past and Present.mp4", { kind: "series", title: "Dark", year: "2017", season: 1, episodes: [3], episodeTitle: "Past and Present" }],
    ["Chernobyl/chernobyl 1x05.mp4", { kind: "series", title: "chernobyl", season: 1, episodes: [5] }],
    ["Dark/S01E04.mp4", { kind: "series", title: "Dark", season: 1, episodes: [4] }],
    ["Blade.Runner.1982.Final.Cut.2160p.mp4", { kind: "movie", title: "Blade Runner", year: "1982", height: 2160 }],
    ["2001 A Space Odyssey (1968) [1080p].mp4", { title: "2001 A Space Odyssey", year: "1968", height: 1080 }],
    ["1917.mp4", { title: "1917", year: undefined }],
    ["Pelíšky.1999.CZ.dabing.mp4", { title: "Pelíšky", year: "1999" }],
    ["Heat (1995)/heat-disc.mp4", { title: "Heat", year: "1995" }],
    ["The Matrix {tmdb-603}.mp4", { title: "The Matrix", tmdbId: 603 }],
    ["Home video 1920x1080.mp4", { kind: "movie", title: "Home video 1920x1080" }],
    ["What's Up, Doc (1972).mp4", { title: "What's Up, Doc", year: "1972" }],
  ];
  for (const [path, expected] of cases) {
    const named = parseName(path);
    for (const [key, value] of Object.entries(expected)) {
      assert.deepEqual(named[key as keyof typeof named], value, `${path}: ${key}`);
    }
  }
});

test("folds, labels and makes addresses", () => {
  assert.equal(fold("  Perníkový—táta: Díl 2 "), "pernikovy tata dil 2");
  assert.equal(slugOf("Pelíšky", "1999"), "pelisky-1999");
  assert.notEqual(slugOf("千と千尋"), slugOf("もののけ姫"));
  for (const title of ["千と千尋", "a".repeat(400), "!!!"]) assert.match(slugOf(title, "2001"), /^[A-Za-z0-9_-]{1,200}$/);
  assert.deepEqual(["", "cs", "ENG", "cz/sk", "german_forced"].map(subtitleLabel), ["Subtitles", "Czech", "English", "Czech/Slovak", "German forced"]);
});

test("picks the TMDB title by name, then votes, then year", () => {
  const results = [
    { id: 1, title: "The Matrix Reloaded", release_date: "2003-05-15", vote_count: 9000 },
    { id: 2, title: "Matrix", release_date: "1993-03-01", vote_count: 50 },
    { id: 3, title: "The Matrix", original_title: "Matrix", release_date: "1999-03-30", vote_count: 26000 },
  ];
  assert.equal(pick([{ name: "Matrix", results }]), 3);
  assert.equal(pick([{ name: "Matrix", results }], "1993"), 2);
  assert.equal(pick([{ name: "Matrix 2", results }], "2003"), 1);
  assert.equal(pick([{ name: "Matrix 2", results }]), null);
});

test("reads byte ranges", () => {
  assert.deepEqual(parseRange("bytes=0-99", 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRange("bytes=900-", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=-100", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=-5000", 1000), { start: 0, end: 999 });
  assert.deepEqual(parseRange("bytes=0-5000", 1000), { start: 0, end: 999 });
  assert.equal(parseRange("bytes=1000-", 1000), "invalid");
  assert.equal(parseRange("bytes=-0", 1000), "invalid");
  for (const other of [null, "bytes=5-2", "bytes=0-1,5-6", "items=0-1", "bytes=-"]) assert.equal(parseRange(other, 1000), null);
});

// ---------------------------------------------------- cache

test("the same work runs once and stops when nobody waits", async () => {
  const flights = new Flights();
  let started = 0;
  let stopped = false;
  const work = (signal: AbortSignal) => {
    started++;
    signal.addEventListener("abort", () => (stopped = true));
    return sleep(30, "done", { signal });
  };
  const [a, b] = [new AbortController(), new AbortController()];
  const first = flights.run("k", work, a.signal);
  const second = flights.run("k", work, b.signal);
  a.abort();
  await assert.rejects(first);
  assert.equal(stopped, false);
  assert.equal(await second, "done");
  assert.equal(started, 1);

  const c = new AbortController();
  const alone = flights.run("k", work, c.signal);
  c.abort();
  await assert.rejects(alone);
  assert.equal(stopped, true);
});

test("gives stale answers at once, refreshes behind them and survives a restart", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "spilled-cache-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, "cache.db");
  let cache = new Cache(file);
  let n = 0;
  const load = async () => ({ n: ++n });
  assert.deepEqual(await cache.json("a", 1000, load), { n: 1 });
  assert.deepEqual(await cache.json("a", 1000, load), { n: 1 });
  cache.close();
  cache = new Cache(file);
  await sleep(5);
  assert.deepEqual(await cache.json("a", 0, load), { n: 1 }, "stale from disk");
  await sleep(5);
  assert.deepEqual(cache.peek("a")?.value, { n: 2 });
  // A refresh that fails leaves the answer alone.
  assert.deepEqual(await cache.json("a", 0, () => Promise.reject(new Error("down"))), { n: 2 });
  await sleep(5);
  assert.deepEqual(cache.peek("a")?.value, { n: 2 });
  cache.close();

  writeFileSync(file, "this is not a database, it is just some text that is long enough to be read as one");
  cache = new Cache(file);
  assert.equal(cache.peek("a"), undefined);
  cache.close();
});

test("stays under its size limit and drops what was used longest ago", async () => {
  const cache = new Cache(":memory:", 100_000);
  const load = (size: number) => async () => ({ body: Buffer.alloc(size, 1), type: "image/png" });
  for (let i = 0; i < 50; i++) {
    await cache.blob(`k${i}`, load(5000));
    await sleep(1);
    assert.ok(cache.bytes <= 100_000);
  }
  let asked = 0;
  const counted = async () => (asked++, { body: Buffer.alloc(1), type: "" });
  await cache.blob("k49", counted);
  assert.equal(asked, 0);
  await cache.blob("k0", counted);
  assert.equal(asked, 1);
  cache.close();
});

// ---------------------------------------------------- outbound

test("refuses private addresses, by name, written out and after a redirect", async (t) => {
  let hits = 0;
  const server = createServer((_, res) => {
    hits++;
    res.end("secret");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  const outbound = new Outbound({ resolver: async () => [{ address: "127.0.0.1", family: 4 }] });
  t.after(() => outbound.close());
  for (const host of ["rebind.example", "127.0.0.1", "[::1]", "0x7f.1"]) {
    await assert.rejects(outbound.fetch(`http://${host}:${port}/`), host);
  }
  await assert.rejects(outbound.fetch("file:///etc/passwd"));
  assert.equal(hits, 0);
});

test("checks each redirect, unpacks gzip, limits size and time", async (t) => {
  const server = createServer((req, res) => {
    if (req.url === "/away") res.writeHead(302, { location: "http://elsewhere.example/" }).end();
    else if (req.url === "/hop") res.writeHead(302, { location: "/zip" }).end();
    else if (req.url === "/zip") res.writeHead(200, { "content-encoding": "gzip", "content-type": "text/plain" }).end(gzipSync("hello"));
    else if (req.url === "/bomb") res.writeHead(200, { "content-encoding": "gzip" }).end(gzipSync(Buffer.alloc(1_000_000)));
    else if (req.url === "/big") res.end(Buffer.alloc(1_000_000));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => (server.closeAllConnections(), server.close()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const outbound = new Outbound({ allowPrivate: true });
  t.after(() => outbound.close());
  const allow = (url: URL) => url.hostname === "127.0.0.1";
  assert.equal((await outbound.fetch(`${base}/hop`, { redirects: 1, allow })).body.toString(), "hello");
  await assert.rejects(outbound.fetch(`${base}/hop`), /redirects/);
  await assert.rejects(outbound.fetch(`${base}/away`, { redirects: 3, allow }), /Refusing elsewhere/);
  await assert.rejects(outbound.fetch(`${base}/big`, { maxBytes: 1000 }), /too large/);
  await assert.rejects(outbound.fetch(`${base}/bomb`, { maxBytes: 5000 }));
  await assert.rejects(outbound.fetch(`${base}/silent`, { timeout: 50 }));
});
