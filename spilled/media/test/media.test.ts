import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, promises as fs, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createMedia, optionsFromEnv } from "../src/index.ts";
import type { MediaOptions } from "../src/config.ts";
import type { Fetched, FetchOptions } from "../src/outbound.ts";
import type { RequestContext } from "../src/types.ts";

const MEMBER: RequestContext = { viewer: { accountId: "a", role: "member" }, clientIp: "192.0.2.1" };
const GUEST: RequestContext = { viewer: null, clientIp: "192.0.2.2" };
const VIDEO = Buffer.from(Array.from({ length: 700_000 }, (_, i) => i % 251));

const HEAT = { id: 949, title: "Heat", release_date: "1995-12-15", poster_path: "/heat.jpg", vote_count: 7000, vote_average: 7.93 };
const DARK = { id: 70523, name: "Dark", first_air_date: "2017-12-01", poster_path: "/dark.jpg", vote_count: 7000 };
const DUNE = { id: 438631, title: "Dune", release_date: "2021-09-15", poster_path: "/dune.jpg", vote_count: 9000 };
const TMDB: Record<string, unknown> = {
  "/search/movie?query=heat": { results: [HEAT] },
  "/search/tv?query=dark": { results: [DARK] },
  "/search/multi?query=heat": { results: [{ ...HEAT, media_type: "movie" }] },
  "/search/multi?query=nelítostný souboj": { results: [{ ...HEAT, media_type: "movie" }] },
  "/search/multi?query=dune": { results: [{ ...DUNE, media_type: "movie" }] },
  "/movie/949": {
    ...HEAT,
    imdb_id: "tt0113277",
    overview: "Cops and robbers.",
    genres: [{ name: "Crime" }],
    credits: { cast: [{ id: 1158, name: "Al Pacino", character: "Hanna", profile_path: "/al.jpg" }], crew: [{ job: "Director", name: "Michael Mann" }] },
    images: { backdrops: [{ file_path: "/words.jpg", iso_639_1: "en" }, { file_path: "/clean.jpg", iso_639_1: null }], logos: [{ file_path: "/logo.png", iso_639_1: "en" }] },
  },
  "/movie/438631": DUNE,
  "/tv/70523": {
    ...DARK,
    seasons: [{ season_number: 0 }, { season_number: 1 }],
    "season/1": { episodes: [{ episode_number: 1, name: "Secrets", overview: "It begins.", still_path: "/s.jpg", air_date: "2017-12-01" }, { episode_number: 2, name: "Lies" }] },
  },
  "/movie/949/images": { posters: [{ file_path: "/p1.jpg", iso_639_1: "cs" }], backdrops: [], logos: [] },
  "/trending/all/week": { results: [{ ...HEAT, media_type: "movie" }, { ...DUNE, media_type: "movie" }] },
  "/person/1158": { name: "Al Pacino", combined_credits: { cast: [{ ...HEAT, media_type: "movie", character: "Hanna" }], crew: [{ ...HEAT, media_type: "movie", job: "Director" }] } },
};

/** Stands in for TMDB and its picture host. */
function network() {
  const state = { calls: [] as string[], down: false };
  const answer = (status: number, body: string | Buffer, type = "application/json"): Fetched => ({ status, type, retryAfter: 0, body: Buffer.from(body) });
  const fetch = async (address: string, { headers }: FetchOptions): Promise<Fetched> => {
    const url = new URL(address);
    state.calls.push(address);
    await sleep(1);
    if (headers?.authorization === "Bearer broken") return answer(401, "{}");
    if (state.down) throw new Error(`connect failed ${address}`);
    if (url.hostname === "image.tmdb.org") return url.pathname.endsWith(".html") ? answer(200, "<html>", "text/html") : answer(200, "picture", "image/svg+xml");
    const query = url.searchParams.get("query");
    const value = TMDB[url.pathname.slice(2) + (query ? `?query=${query.toLowerCase()}` : "")];
    return value ? answer(200, JSON.stringify(value)) : query || /popular|top_rated|now_playing/.test(address) ? answer(200, '{"results":[]}') : answer(404, "{}");
  };
  return { state, fetch };
}

async function setup(t: TestContext, extra: Partial<MediaOptions> = {}, data: Record<string, unknown> = {}) {
  const folder = mkdtempSync(join(tmpdir(), "spilled-media-"));
  const dataPath = join(folder, "data");
  const mediaRoot = join(folder, "media");
  const vaultPath = join(folder, "vault");
  let age = 0;
  const file = (path: string, content: string | Buffer = VIDEO) => {
    const full = join(folder, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
    const time = new Date(Date.UTC(2026, 0, 1) - ++age * 60_000);
    utimesSync(full, time, time);
  };
  file("media/Heat (1995).mp4");
  file("media/Heat (1995).srt", "1\n00:00:01,000 --> 00:00:02,000\nHello\n");
  file("media/Heat (1995).czech.srt", Buffer.from([...Buffer.from("1\n00:00:01,000 --> 00:00:02,000\n"), 0x9e, 0x6c, 0x75, 0x9d]));
  file("media/Heat (1995) 1080p.mp4", "other");
  file("vault/Series/Dark/Season 01/Dark - S01E01.webm");
  file("vault/Series/Dark/Season 01/Dark - S01E10.webm");
  file("vault/notes.txt", "no video");
  mkdirSync(dataPath, { recursive: true });
  for (const [name, value] of Object.entries(data)) writeFileSync(join(dataPath, name), JSON.stringify(value));
  const net = network();
  const options: MediaOptions = { dataPath, mediaRoot, vaultPath, tmdb: { token: "t" }, fetch: net.fetch, ...extra };
  let media = createMedia(options);
  const close = async () => {
    await media.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  };
  t.after(close);
  await media.refresh();
  // Titles are looked up behind the scenes.
  await sleep(120);
  const send = async (path: string, init: RequestInit = {}, ctx = MEMBER) => {
    const response = await media.handle(new Request(`http://localhost${path}`, init), ctx);
    assert.ok(response, `${path} is ours`);
    return response;
  };
  const get = async (path: string, ctx = MEMBER, status = 200) => {
    const response = await send(path, {}, ctx);
    const body = await response.text();
    assert.equal(response.status, status, `${path}: ${body}`);
    return JSON.parse(body);
  };
  const restart = async () => {
    await media.close();
    media = createMedia(options);
    await media.refresh();
  };
  return { folder, dataPath, file, net: net.state, send, get, restart, refresh: () => media.refresh() };
}

test("plays your own film end to end", async (t) => {
  const { get, send } = await setup(t);
  assert.deepEqual(await get("/health/ready"), { service: "spilled-server", status: "ready" });
  const [hit] = await get("/api/search?q=heat");
  assert.deepEqual([hit.provider, hit.kind, hit.slug, hit.playable], ["library", "movie", "heat-1995", true]);
  const title = await get(`/api/titles/${hit.provider}/${hit.kind}/${hit.slug}`);
  assert.equal(title.meta.tmdbId, 949);
  assert.equal(title.meta.backdrop, "https://image.tmdb.org/t/p/original/clean.jpg");
  assert.equal(title.meta.banner, "https://image.tmdb.org/t/p/original/words.jpg");
  assert.deepEqual(title.meta.directors, ["Michael Mann"]);
  assert.equal(title.meta.rating, 7.9);

  const play = await get("/api/titles/library/movie/heat-1995/movie/play");
  assert.deepEqual([play.kind, play.host, play.hostLabel], ["file", "library", "Your files · 1080p"]);
  const next = await get("/api/titles/library/movie/heat-1995/movie/play?skip=library");
  assert.notEqual(next.stream, play.stream);
  assert.deepEqual(next.subtitles.map((s: { label: string; default: boolean }) => [s.label, s.default]), [["Subtitles", true], ["Czech", false]]);
  await get("/api/titles/library/movie/heat-1995/movie/play?skip=library,library-2", MEMBER, 502);
  const { players } = await get("/api/titles/library/movie/heat-1995/movie/players");
  assert.equal(players.length, 2);
  assert.equal((await get(`/api/titles/library/movie/heat-1995/movie/play?source=${players[1].id}`)).stream, next.stream);

  const whole = await send(next.stream);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get("content-type"), "video/mp4");
  assert.ok(Buffer.from(await whole.arrayBuffer()).equals(VIDEO));
  const part = await send(next.stream, { headers: { range: "bytes=300000-600000" } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), `bytes 300000-600000/${VIDEO.length}`);
  assert.ok(Buffer.from(await part.arrayBuffer()).equals(VIDEO.subarray(300_000, 600_001)));
  assert.equal((await send(next.stream, { headers: { range: "bytes=9999999-" } })).status, 416);
  const etag = whole.headers.get("etag")!;
  assert.equal((await send(next.stream, { headers: { "if-none-match": etag } })).status, 304);
  assert.equal((await send(next.stream, { headers: { range: "bytes=0-1", "if-range": '"old"' } })).status, 200);
  const head = await send(next.stream, { method: "HEAD" });
  assert.deepEqual([head.status, head.headers.get("content-length"), head.body], [200, String(VIDEO.length), null]);
  assert.match((await send(`${next.stream}?download`)).headers.get("content-disposition")!, /filename\*=UTF-8''Heat%20%281995%29\.mp4/);

  assert.match(await (await send(next.subtitles[0].url)).text(), /^WEBVTT\n\n1\n00:00:01\.000/);
  assert.match(await (await send(next.subtitles[1].url)).text(), /žluť/, "older Czech encoding");
  assert.equal((await send(`${play.stream}/captions`)).status, 404);
  assert.equal((await send("/media/nope")).status, 404);
});

test("shows a series with TMDB's episode names", async (t) => {
  const { get } = await setup(t);
  const title = await get("/api/titles/library/series/dark");
  assert.deepEqual(title.seasons.map((s: { number: number; episodes: { code: string; title?: string }[] }) => [s.number, s.episodes.map((e) => [e.code, e.title])]), [
    [1, [["s01e01", "Secrets"], ["s01e10", undefined]]],
  ]);
  const online = await get("/api/titles/tmdb/series/70523");
  assert.deepEqual(online.seasons[0].episodes.map((e: { playable: boolean }) => e.playable), [true, false]);
  assert.deepEqual(online.alternatives, [{ provider: "library", providerLabel: "Your files", kind: "series", slug: "dark" }]);
  assert.match((await get("/api/titles/tmdb/series/70523/s1e1/play")).stream, /^\/media\/[0-9a-f]{64}$/);
  assert.equal((await get("/api/titles/tmdb/series/70523/s01e02/play", MEMBER, 404)).code, "not_available");
  assert.equal((await get("/api/titles/library/series/dark/movie/play", MEMBER, 400)).error, "Invalid episode.");
  assert.deepEqual(await get("/api/titles/library/series/dark/languages?season=1"), {
    episodes: { s01e01: [{ id: "original", label: "Original" }], s01e10: [{ id: "original", label: "Original" }] },
  });
  assert.deepEqual(await get("/api/titles/library/series/dark/s01e01/skips"), { segments: [] });
});

test("search, rows, people and matches", async (t) => {
  const { get } = await setup(t);
  assert.equal((await get("/api/search?q=heat")).length, 1, "yours and TMDB's are one result");
  assert.equal((await get(`/api/search?q=${encodeURIComponent("Nelítostný souboj")}`))[0].slug, "heat-1995", "found by its Czech name");
  const [dune] = await get("/api/search?q=dune");
  assert.deepEqual([dune.provider, dune.slug, dune.playable], ["tmdb", "438631", false]);
  assert.equal((await get("/api/search?q=heat&provider=tmdb"))[0].provider, "tmdb");
  await get("/api/search?q=h", MEMBER, 400);

  const { enabled, rails } = await get("/api/discover");
  assert.equal(enabled, true);
  assert.deepEqual(rails.map((r: { id: string; items: { playable: boolean }[] }) => [r.id, r.items.map((i) => i.playable)]), [["trending", [true, false]]]);
  assert.deepEqual((await get("/api/tmdb/movie/949/match")).matches.map((m: { provider: string; slug: string }) => [m.provider, m.slug]), [["library", "heat-1995"], ["tmdb", "949"]]);
  await get("/api/tmdb/movie/1/match", MEMBER, 404);
  const person = await get("/api/person/1158");
  assert.deepEqual([person.name, person.credits.length, person.credits[0].overview], ["Al Pacino", 1, "as Hanna"]);

  const [row] = await get("/api/feeds");
  assert.deepEqual(row.items.map((i: { slug: string }) => i.slug), ["heat-1995", "dark"], "newest first");
  assert.deepEqual(row.items.map((i: { tmdbId?: number }) => i.tmdbId), [949, 70523]);
  const [library] = await get("/api/providers");
  const [feed] = library.feeds;
  assert.equal(feed.title, row.title);
  assert.deepEqual(await get(`/api/feeds/${library.id}/${feed.id}?page=1`), { items: row.items, next: null });
  assert.equal((await get("/api/library")).length, 4);
});

test("guests do not learn what is in your files", async (t) => {
  let shared = false;
  const { get } = await setup(t, { guestsSeeLibrary: () => shared });
  assert.equal((await get("/api/search?q=heat", GUEST))[0].provider, "tmdb");
  await get("/api/titles/library/movie/heat-1995", GUEST, 404);
  await get("/api/titles/library/movie/heat-1995/movie/play", GUEST, 404);
  await get("/api/titles/tmdb/movie/949/movie/play", GUEST, 404);
  const online = await get("/api/titles/tmdb/movie/949", GUEST);
  assert.deepEqual([online.playable, online.alternatives], [false, []]);
  assert.deepEqual((await get("/api/discover", GUEST)).rails[0].items.map((i: { playable: boolean }) => i.playable), [false, false]);
  assert.deepEqual((await get("/api/tmdb/movie/949/match", GUEST)).matches.map((m: { provider: string }) => m.provider), ["tmdb"]);
  assert.deepEqual(await get("/api/feeds", GUEST), []);
  await get("/api/feeds/library/recent", GUEST, 404);
  assert.deepEqual((await get("/api/providers", GUEST)).map((p: { id: string }) => p.id), ["tmdb"]);
  shared = true;
  assert.equal((await get("/api/search?q=heat", GUEST))[0].provider, "library");
  const [library] = await get("/api/providers", GUEST);
  assert.equal(library.feeds[0].id, "recent");
});

test("says clearly what is not available", async (t) => {
  const { get, send, restart } = await setup(t, { tmdb: {} });
  assert.deepEqual(await get("/api/providers"), [
    { id: "library", label: "Your files", playable: true, feeds: [{ id: "recent", title: "Recently added" }] },
  ]);
  assert.deepEqual(await get("/api/discover"), { enabled: false, rails: [] });
  assert.deepEqual(await get("/api/downloads"), { ffmpeg: false, jobs: [] });
  assert.equal((await get("/api/titles/library/movie/heat-1995")).title, "Heat");
  for (const path of ["/api/stream?url=https://example.com/a.m3u8", "/api/subtitles?url=x", "/api/person/1158", "/api/titles/tmdb/movie/949", "/api/titles/other/series/dark", "/api/artwork/library/movie/heat-1995", "/api/feeds/other/new", "/api/titles/library/movie/gone"]) {
    const answer = await get(path, MEMBER, 404);
    assert.equal(answer.code, "not_available", path);
    assert.ok(answer.error);
  }
  assert.equal((await send("/api/downloads", { method: "POST", body: "{}" })).status, 404);
  assert.equal((await send("/api/search?q=heat", { method: "POST" })).status, 405);
  const { handle, close } = createMedia({ dataPath: mkdtempSync(join(tmpdir(), "spilled-empty-")) });
  t.after(close);
  assert.equal(await handle(new Request("http://localhost/api/library/link", { method: "POST" }), MEMBER), null);
  assert.equal(await handle(new Request("http://localhost/api/session"), MEMBER), null);
  assert.deepEqual(await (await handle(new Request("http://localhost/api/providers"), MEMBER))!.json(), []);
  await restart();
});

test("keeps working from the cache when TMDB is down", async (t) => {
  const { get, net, restart } = await setup(t);
  await get("/api/discover");
  net.down = true;
  await restart();
  net.calls.length = 0;
  assert.equal((await get("/api/titles/library/movie/heat-1995")).meta.tmdbId, 949);
  assert.equal((await get("/api/discover")).rails.length, 1);
  assert.equal(net.calls.length, 0);
  assert.match((await get("/api/search?q=unknown", MEMBER, 502)).error, /cannot be reached/);
  await get("/api/person/1158", MEMBER, 502);
  assert.equal(net.calls.length, 1, "does not keep knocking");
});

test("uses the API key when TMDB refuses the token", async (t) => {
  const { get, net } = await setup(t, { tmdb: { token: "broken", key: "k" } });
  assert.equal((await get("/api/titles/tmdb/movie/949")).title, "Heat");
  assert.ok(net.calls.at(-1)!.includes("api_key=k"));
  const alone = await setup(t, { tmdb: { token: "broken" } });
  alone.net.calls.length = 0;
  for (let i = 0; i < 3; i++) await alone.get("/api/titles/tmdb/movie/949", MEMBER, 502);
  assert.ok(alone.net.calls.length <= 2, "does not ask again each time");
});

test("artwork: old choices count, new ones are saved, reset goes back", async (t) => {
  const old = "https://image.tmdb.org/t/p/w500/old.jpg";
  const { get, send, dataPath } = await setup(t, {}, {
    "artwork.json": { "bombuj/movie/heat": { poster: old }, "svetserialu/series/other": { poster: old } },
    "links.json": { "movie:949": { sites: [{ provider: "bombuj", kind: "movie", slug: "heat" }], checked: 1 } },
  });
  const poster = async (path = "library/movie/heat-1995") => (await get(`/api/titles/${path}`)).meta.poster;
  assert.equal(await poster(), old);
  assert.equal((await get("/api/titles/bombuj/movie/heat")).slug, "949", "an old saved address still leads somewhere");
  assert.equal((await get("/api/artwork/library/movie/heat-1995")).posters[0].language, "cs");
  const put = (body: unknown, ctx = MEMBER) => send("/api/artwork/library/movie/heat-1995", { method: "PUT", body: JSON.stringify(body) }, ctx);
  const backdrop = "https://image.tmdb.org/t/p/w1280/new.jpg";
  assert.equal((await put({ backdrop })).status, 204);
  assert.equal((await get("/api/titles/tmdb/movie/949")).meta.backdrop, backdrop, "the same title everywhere");
  assert.equal(await poster(), old, "the other picture stays");
  assert.equal((await put({ poster: "https://evil.example/x.jpg" })).status, 400);
  assert.equal((await put({ poster: "https://image.tmdb.org/t/p/w500/a.jpg\"onload" })).status, 400);
  assert.equal((await put({ reset: true })).status, 204);
  assert.equal(await poster(), "https://image.tmdb.org/t/p/w500/heat.jpg");
  const saved = JSON.parse(readFileSync(join(dataPath, "artwork.json"), "utf8"));
  assert.deepEqual(saved["svetserialu/series/other"], { poster: old }, "nothing else is lost");
  const guest = await send("/api/artwork/tmdb/movie/949", { method: "PUT", body: "{}" }, GUEST);
  assert.equal(guest.status, 401);
});

test("pictures come only from known hosts and are kept", async (t) => {
  const { send, net, restart } = await setup(t);
  const of = (url: string) => `/api/image?url=${encodeURIComponent(url)}`;
  const picture = await send(of("https://image.tmdb.org/t/p/w500/a.svg"));
  assert.equal(await picture.text(), "picture");
  assert.match(picture.headers.get("content-security-policy")!, /sandbox/);
  await restart();
  net.calls.length = 0;
  assert.equal(await (await send(of("https://image.tmdb.org/t/p/w500/a.svg"))).text(), "picture");
  assert.equal(net.calls.length, 0);
  for (const [url, status] of [["http://127.0.0.1/", 403], ["https://image.tmdb.org.evil.example/a", 403], ["https://image.tmdb.org:8443/a", 403], ["nonsense", 400], ["https://image.tmdb.org/page.html", 415]] as const) {
    assert.equal((await send(of(url))).status, status, url);
  }
});

test("notices new and removed files", async (t) => {
  const { file, folder, get, refresh } = await setup(t);
  file("media/New One (2020).mp4");
  file("media/New One (2020).vtt", "WEBVTT\n\n00:01.000 --> 00:02.000\nHi");
  rmSync(join(folder, "media/Heat (1995).mp4"));
  await refresh();
  const titles = (await get("/api/library")).map((v: { title: string; captions: boolean }) => [v.title, v.captions]);
  assert.deepEqual(titles, [["Dark - S01E01", false], ["Dark - S01E10", false], ["Heat (1995) 1080p", false], ["New One (2020)", true]]);
});

test("waits for the first scan and distinguishes indexing from a missing file", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "spilled-indexing-"));
  const root = join(folder, "media");
  mkdirSync(root);
  writeFileSync(join(root, "Heat (1995) {tmdb-949}.mp4"), "");
  writeFileSync(join(root, "Unknown.mp4"), "");
  let release!: () => void;
  const scan = new Promise<void>((resolve) => { release = resolve; });
  const readdir = fs.readdir;
  t.mock.method(fs, "readdir", async (...args: Parameters<typeof readdir>) => {
    if (args[0] === root) await scan;
    return readdir(...args);
  });
  const { fetch } = network();
  const media = createMedia({ dataPath: join(folder, "data"), mediaRoot: root, tmdb: { token: "t" }, fetch, indexWaitMs: 100 });
  t.after(async () => {
    release();
    await media.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const send = async (path: string, ctx = MEMBER) => (await media.handle(new Request(`http://localhost${path}`), ctx))!;
  const paths = [
    "/api/library", "/api/feeds", "/api/feeds/library/recent", "/api/discover", "/api/search?q=heat",
    "/api/titles/tmdb/movie/949", "/api/titles/tmdb/movie/949/movie/play", "/api/titles/library/movie/heat-1995",
  ];
  await Promise.all(paths.map(async (path) => {
    const response = await send(path);
    assert.equal(response.status, 503, path);
    assert.equal(response.headers.get("retry-after"), "1");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal((await response.json()).code, "library_indexing");
  }));
  assert.deepEqual(await (await send("/api/feeds", GUEST)).json(), []);
  const play = send("/api/titles/tmdb/movie/949/movie/play");
  release();
  assert.match((await (await play).json()).stream, /^\/media\//);
  const [{ items }] = await (await send("/api/feeds")).json();
  assert.equal(items.find((i: { slug: string }) => i.slug === "heat-1995").tmdbId, 949);
  assert.ok(!Object.hasOwn(items.find((i: { slug: string }) => i.slug === "unknown"), "tmdbId"));
  const missing = await send("/api/titles/library/movie/gone");
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, "not_available");
});

test("an unreadable folder does not publish an empty or partial library", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "spilled-unreadable-"));
  const root = join(folder, "media");
  const vault = join(folder, "vault");
  mkdirSync(root);
  writeFileSync(join(root, "Heat (1995).mp4"), "");
  writeFileSync(vault, "not a directory");
  t.mock.method(console, "warn", () => {});
  const media = createMedia({ dataPath: join(folder, "data"), mediaRoot: root, vaultPath: vault });
  t.after(async () => {
    await media.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const send = async (path: string) => (await media.handle(new Request(`http://localhost${path}`), MEMBER))!;
  const assertUnreadable = async (path: string) => {
    const response = await send(path);
    assert.equal(response.status, 503, path);
    assert.equal(response.headers.get("retry-after"), "60");
    assert.equal((await response.json()).code, "library_unreadable");
  };
  await assertUnreadable("/api/feeds");
  await assertUnreadable("/api/titles/library/movie/heat-1995/movie/play");
  await assertUnreadable("/health/ready");
  rmSync(vault);
  mkdirSync(vault);
  await media.refresh();
  assert.equal((await send("/health/ready")).status, 200);
  assert.equal((await send("/api/library")).status, 200);
  rmSync(vault, { recursive: true });
  await media.refresh();
  await assertUnreadable("/api/library");
});

test("reads its settings from the environment", () => {
  const options = optionsFromEnv({ SPILLED_MEDIA_ROOT: "/films", TMDB_API_KEY: " k ", SPILLED_IMAGE_HOSTS: "a.example, b.example" });
  assert.deepEqual([options.mediaRoot, options.vaultPath, options.dataPath, options.tmdb?.key, options.indexIntervalMs], ["/films", "downloads", "data", "k", 60_000]);
  assert.deepEqual(options.imageHosts, ["a.example", "b.example"]);
  assert.equal(options.allowMissingVault, true);
  assert.equal(optionsFromEnv({ SPILLED_VAULT_PATH: "/vault" }).allowMissingVault, false);
  assert.throws(() => optionsFromEnv({ SPILLED_INDEX_INTERVAL_SECS: "0.5" }));
});
