import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { type Core, type CoreOptions, createCore, createPipeline, type Service } from "../src/index.ts";

export const PASSWORD = "correct horse battery";

const cleanups = new WeakMap<TestContext, (() => unknown)[]>();

/** Like `t.after`, but the last thing opened is the first thing closed. */
export function cleanup(t: TestContext, work: () => unknown) {
  let list = cleanups.get(t);
  if (!list) {
    const all: (() => unknown)[] = (list = []);
    cleanups.set(t, all);
    t.after(async () => {
      for (const step of all.reverse()) await step();
    });
  }
  list.push(work);
}

export function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "spilled-core-"));
  cleanup(t, () => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

export type Answer = { status: number; body: any; headers: Headers };

/** A browser: keeps cookies and sends the headers a real one sends. */
export class Browser {
  cookies = new Map<string, string>();
  ip: string;
  host: string;
  headers: Record<string, string> = { "sec-fetch-site": "same-origin" };
  #fetch: (request: Request, clientIp: string) => Promise<Response>;

  constructor(fetch: (request: Request, clientIp: string) => Promise<Response>, ip = "203.0.113.7", host = "cinema.test") {
    this.#fetch = fetch;
    this.ip = ip;
    this.host = host;
  }

  async raw(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    const all = new Headers({ host: this.host, ...this.headers });
    if (this.cookies.size) all.set("cookie", [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "));
    if (body !== undefined) all.set("content-type", "application/json");
    for (const [name, value] of Object.entries(headers)) all.set(name, value);
    const init: RequestInit = { method, headers: all };
    if (body !== undefined) init.body = typeof body === "string" ? body : JSON.stringify(body);
    const response = await this.#fetch(new Request(`https://${this.host}${path}`, init), this.ip);
    for (const cookie of response.headers.getSetCookie()) {
      const [pair, ...attributes] = cookie.split("; ");
      const at = pair!.indexOf("=");
      if (attributes.includes("Max-Age=0")) this.cookies.delete(pair!.slice(0, at));
      else this.cookies.set(pair!.slice(0, at), pair!.slice(at + 1));
    }
    return response;
  }

  async send(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Answer> {
    const response = await this.raw(method, path, body, headers);
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Not every answer is JSON.
    }
    return { status: response.status, body: parsed, headers: response.headers };
  }

  get = (path: string, headers?: Record<string, string>) => this.send("GET", path, undefined, headers);
  post = (path: string, body?: unknown, headers?: Record<string, string>) => this.send("POST", path, body, headers);
}

export type Site = {
  core: Core;
  dir: string;
  fetch: (request: Request, clientIp: string) => Promise<Response>;
  browser(ip?: string): Browser;
  /** Closes the server and opens it again on the same data. */
  restart(options?: Partial<CoreOptions>): Promise<void>;
};

export async function openSite(t: TestContext, options: Partial<CoreOptions> = {}, services: Service[] = []): Promise<Site> {
  const dir = options.dataPath ?? tempDir(t);
  const open = async (extra: Partial<CoreOptions>) => {
    site.core = await createCore({ dataPath: dir, ...options, ...extra });
    site.fetch = createPipeline({ core: site.core, services });
  };
  const site = {
    dir,
    browser: (ip?: string) => new Browser((request, clientIp) => site.fetch(request, clientIp), ip),
    async restart(extra: Partial<CoreOptions> = {}) {
      await site.core.close();
      await open(extra);
    },
  } as Site;
  await open({});
  cleanup(t, () => site.core.close());
  return site;
}

/** Sets the server up and returns the signed-in owner's browser. */
export async function withOwner(site: Site): Promise<Browser> {
  const owner = site.browser();
  const answer = await owner.post("/api/setup", { login: "Ada", password: PASSWORD, displayName: "Ada L" });
  assert.equal(answer.status, 200);
  return owner;
}

export async function withMember(site: Site, owner: Browser, login: string): Promise<Browser> {
  assert.equal((await owner.post("/api/admin/accounts", { login, password: PASSWORD })).status, 201);
  const member = site.browser();
  assert.equal((await member.post("/api/login", { login, password: PASSWORD })).status, 200);
  return member;
}
