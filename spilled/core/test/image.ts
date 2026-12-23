/**
 * Goes through DEPLOY.md with a built image and made-up data: import, start,
 * sign in, play a file, restart, export. Needs Docker, so it is not one of the
 * `npm test` files: `node test/image.ts <image>`.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHmac, randomBytes, scryptSync } from "node:crypto";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashPassword } from "../src/password.ts";
import { PASSWORD } from "./helpers.ts";

const image = process.argv[2];
assert.ok(image, "Usage: node test/image.ts <image>");
const film = join(import.meta.dirname, "../../app/fixtures/media/file.mp4");
const name = `spilled-try-${process.pid}`;
const site = "http://127.0.0.1:3031";

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const quiet = (...args: string[]) => spawnSync("docker", args, { encoding: "utf8" });
async function until(what: string, seconds: number, check: () => Promise<boolean> | boolean) {
  const start = performance.now();
  for (;;) {
    if (await Promise.resolve(check()).catch(() => false)) break;
    assert.ok(performance.now() - start < seconds * 1000, `${what}: not within ${seconds} seconds`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return Math.round(performance.now() - start);
}
const step = (text: string) => console.log(`✔ ${text}`);

const folder = mkdtempSync(join(tmpdir(), "spilled-image-"));
const [old, library] = [join(folder, "old"), join(folder, "library")];
try {
  // ------------------------------------------ the old server, and some films
  mkdirSync(join(old, "state"), { recursive: true });
  mkdirSync(join(old, "downloads"));
  mkdirSync(library);
  // The container runs as another user than this script.
  chmodSync(folder, 0o755);
  cpSync(film, join(library, "Quiet Harbour (1995).mp4"));
  writeFileSync(join(library, "Quiet Harbour (1995).srt"), "1\n00:00:00,000 --> 00:00:01,000\nAhoj\n");
  cpSync(film, join(old, "downloads", "Loud Harbour (1996).mp4"));
  const key = randomBytes(32);
  const older = { salt: "saltsalt", N: 16384, r: 8, p: 1, keyLength: 32 };
  const accounts = [
    { id: "acct_ada", login: "ada", displayName: "Ada", role: "owner", password: await hashPassword(PASSWORD), createdAt: 1, sessionsAfter: 0 },
    { id: "acct_bob", login: "bob", displayName: "Bob", role: "member", password: { ...older, key: scryptSync("older password", "saltsalt", 32, { N: 16384, r: 8, p: 1 }).toString("base64url") }, createdAt: 2, sessionsAfter: 0 },
  ];
  const progress = { k: { t: 5, d: 9, at: Date.now() - 1000, title: "Žluťoučký" } };
  const state: Record<string, unknown> = {
    "accounts.json": { accounts },
    "node.json": { name: "Movie Home", mode: "private", capabilities: { search: true, stream: true, library: false, relay: true } },
    "profiles.json": { profiles: [{ id: "p-ada", name: "Ada", color: "#d9f680", account: "acct_ada" }], progress: { "p-ada": progress }, list: {} },
  };
  for (const [file, value] of Object.entries(state)) writeFileSync(join(old, "state", file), JSON.stringify(value));
  writeFileSync(join(old, "state", "session.key"), key);
  const payload = `acct_ada.${Math.floor(Date.now() / 1000) - 100}`;
  const cookie = `spilled_session=${payload}.${createHmac("sha256", key).update(payload).digest("base64url")}`;

  // --------------------------------------------------------------- the guide
  const tool = (...args: string[]) => docker("run", "--rm", "-v", `${old}:/old:ro`, "-v", `${name}:/data`, image, "spilled-data", ...args);
  assert.match(tool("import", "/old/state", "--dry-run"), /Dry run[^]*accounts +2 +2 +0/);
  assert.match(tool("import", "/old/state"), /^Imported[^]*accounts +2 +2 +0/);
  assert.match(tool("import", "/old/state"), /accounts +2 +0 +0/);
  step("dry run and import");

  const run = ["-v", `${name}:/data`, "-v", `${old}:/old:ro`, "-v", `${library}:/media:ro`, "-e", "SPILLED_VAULT_PATH=/old/downloads", "-p", "127.0.0.1:3031:3030"];
  docker("run", "-d", "--name", name, ...run, image);
  const get = (path: string, headers: Record<string, string> = {}) => fetch(site + path, { headers, redirect: "manual" });
  const ok = (path: string) => async () => (await get(path)).status === 200;
  step(`/health/live after ${await until("/health/live", 30, ok("/health/live"))} ms`);
  step(`/health/ready after ${await until("/health/ready", 30, ok("/health/ready"))} ms more`);

  const session = async () => (await (await get("/api/session", { cookie })).json()) as any;
  assert.equal((await session()).account?.login, "ada");
  const login = (login: string, password: string) =>
    fetch(`${site}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ login, password }) });
  assert.equal((await login("ada", PASSWORD)).status, 200);
  assert.equal((await login("bob", "older password")).status, 200);
  assert.equal((await login("ada", "wrong password")).status, 401);
  assert.deepEqual(((await (await get("/api/profiles/p-ada/state", { cookie })).json()) as any).progress, progress);
  step("still signed in, both kinds of password, progress");

  const home = await get("/", { cookie });
  assert.equal(home.status, 200);
  assert.match(await home.text(), /^<!doctype html>/i);
  assert.equal((await get("/remote")).status, 200);
  step("pages");

  const files = (await (await get("/api/library", { cookie })).json()) as { id: string }[];
  assert.equal(files.length, 2, "one from the library, one from the old downloads");
  const video = readFileSync(film);
  for (const query of ["quiet", "loud"]) {
    const [hit] = (await (await get(`/api/search?q=${query}`, { cookie })).json()) as any[];
    const play = (await (await get(`/api/titles/library/movie/${hit.slug}/movie/play`, { cookie })).json()) as any;
    const whole = await get(play.stream, { cookie });
    assert.deepEqual([whole.status, whole.headers.get("content-type")], [200, "video/mp4"]);
    assert.ok(Buffer.from(await whole.arrayBuffer()).equals(video), "every byte of the film");
    const part = await get(play.stream, { cookie, range: "bytes=1000-1999" });
    assert.equal(part.status, 206);
    assert.ok(Buffer.from(await part.arrayBuffer()).equals(video.subarray(1000, 2000)));
    assert.equal((await get(play.stream)).status, 401, "not without signing in");
    if (query === "quiet") assert.match(await (await get(play.subtitles[0].url, { cookie })).text(), /^WEBVTT[^]*Ahoj/);
  }
  step("plays a film from the library and one from the old downloads, with subtitles");

  assert.equal(docker("exec", name, "id", "-u"), "1000");
  assert.notEqual(quiet("exec", name, "touch", "/media/x").status, 0);
  await until("Docker's own health check", 60, () => docker("inspect", "-f", "{{.State.Health.Status}}", name) === "healthy");
  step("runs without root rights, can't write to the library, and Docker sees it as healthy");
  console.log(`  memory: ${docker("stats", "--no-stream", "--format", "{{.MemUsage}}", name)}`);

  const before = performance.now();
  docker("stop", name);
  const stopping = Math.round(performance.now() - before);
  assert.equal(docker("inspect", "-f", "{{.State.ExitCode}}", name), "0", "it stops by itself, it isn't killed");
  docker("start", name);
  await until("starting again", 30, ok("/health/ready"));
  assert.equal((await session()).account?.login, "ada");
  step(`stops in ${stopping} ms and comes back with its data`);
  docker("stop", name);

  docker("run", "--rm", "--user", "root", "-v", `${name}:/data`, "-v", `${old}:/old`, image, "spilled-data", "export", "/old/state.new");
  // They belong to root now, as the old server's files do.
  const exported = docker("run", "--rm", "-v", `${old}:/old:ro`, "--user", "root", image, "cat", "/old/state.new/accounts.json");
  assert.deepEqual((JSON.parse(exported) as any).accounts.map((a: any) => a.login), ["ada", "bob"]);
  docker("start", name);
  await until("starting after an export", 30, ok("/health/live"));
  assert.equal((await session()).account?.login, "ada");
  step("export for switching back");

  const { stdout, stderr } = quiet("logs", name);
  assert.doesNotMatch(stdout + stderr, /error|warning/i);
  step("nothing but its own messages in the log");
  const size = docker("run", "--rm", "--user", "root", image, "du", "-xsm", "/").split(/\s/)[0];
  console.log(`  image: ${size} MB unpacked`);
} catch (error) {
  const { stdout, stderr } = quiet("logs", name);
  console.error(`The container said:\n${stdout}${stderr}`);
  throw error;
} finally {
  quiet("rm", "-f", name);
  quiet("volume", "rm", name);
  // Some of it was written by root in a container.
  quiet("run", "--rm", "--user", "root", "-v", `${folder}:/folder`, image, "sh", "-c", "rm -rf /folder/*");
  rmSync(folder, { recursive: true, force: true });
}
