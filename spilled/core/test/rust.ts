/** Runs the real Rust server, see `rust.test.ts`. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";
import { createCore, createPipeline, toNodeListener } from "../src/index.ts";
import { Browser, cleanup, tempDir } from "./helpers.ts";

export const binary = process.env.SPILLED_RUST_SERVER;
export const options = { skip: binary ? false : "SPILLED_RUST_SERVER is not set" };

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** A browser that talks to a real address. */
export const browse = (url: string) =>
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

export async function until(check: () => Promise<boolean>) {
  for (let i = 0; i < 150; i++) {
    if (await check().catch(() => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail("It never happened.");
}

export async function newServer(t: TestContext, name: string, hub?: string, dataPath = tempDir(t)) {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const core = await createCore({ dataPath, hub, outbound: { allowPrivate: true }, settings: { name, publicUrl: url } });
  const server = createServer(toNodeListener(createPipeline({ core, services: [] }), { trustedProxies: [] }));
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  let open = true;
  const stop = async () => {
    if (!open) return;
    open = false;
    server.closeAllConnections();
    server.close();
    await core.close();
  };
  cleanup(t, stop);
  return { url, stop, browser: () => browse(url), listening: () => core.listening(server.address() as AddressInfo) };
}

