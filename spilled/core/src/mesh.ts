/**
 * The server network. Anyone can run a server; each one announces itself to a
 * hub. The hub then lets a browser use the network through the hub alone:
 *
 * - `username.servername` signs in on the named server. The hub keeps that
 *   server's session and passes the browser's requests on to it.
 * - A signed-out visitor of a private hub browses through a public server.
 *
 * Browsers never connect to the other servers. The other servers are run by
 * strangers, so nothing they send may act in the name of this site: see
 * `cleanHeaders`.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";
import type { Dispatcher } from "undici";
import type { AccountRoutes } from "./account-routes.ts";
import { tooManyAttempts } from "./account-routes.ts";
import { type Accounts, SESSION_COOKIE, seconds } from "./accounts.ts";
import type { Db } from "./db.ts";
import { type Guard, guestAllowed, slowDown } from "./guard.ts";
import {
  cookieValues,
  crossSiteResponse,
  failure,
  isCrossSite,
  isObject,
  json,
  noContent,
  optionalText,
  pathOf,
  readBody,
  readObject,
  type Router,
  setCookie,
  text,
  webStream,
} from "./http.ts";
import { AttemptLimiter } from "./limits.ts";
import type { Outbound } from "./outbound.ts";
import type { Remote } from "./remote.ts";
import { type Capabilities, networkName, parseCapabilities, type Settings, slug } from "./settings.ts";
import type { JsonObject } from "./types.ts";

export const REMOTE_COOKIE = "spilled_remote";
const YEAR = 365 * 86400;
/** A server is online when it announced itself this recently (seconds). */
const PEER_TTL = 15 * 60;
/** A signed name stays reserved this long after its server was last seen. */
const NAME_HELD = 90 * 86400;
const MAX_PEERS = 2000;
const ANNOUNCE_EVERY_MS = 5 * 60_000;
const SIGNATURE_AGE = 10 * 60;
const FAILED_MS = 60_000;
const MAX_UPLOAD = 16 * 1024 * 1024;
/** Marks a request one server passes to another, which must not pass it on. */
const HOP = "x-spilled-hop";

/** Paths where another server's answer can stand in for this one's. */
const GUEST_CAPABILITIES: Capabilities = { search: true, stream: true, library: false, relay: false };

type Peer = {
  network: string;
  name: string;
  url: string;
  mode: "public" | "private";
  capabilities: Capabilities;
  key: string | null;
  seenAt: number;
};
type PeerRow = Omit<Peer, "capabilities" | "seenAt"> & { capabilities: string; seen_at: number };
type RemoteSession = { id: string; network: string; url: string; key: string | null; cookie: string; used_at: number };

const fromRow = ({ capabilities, seen_at, ...row }: PeerRow): Peer => ({
  ...row,
  capabilities: JSON.parse(capabilities) as Capabilities,
  seenAt: seen_at,
});

// ------------------------------------------------------------------ headers

const REQUEST_HEADERS = [
  "accept",
  "accept-encoding",
  "accept-language",
  "content-type",
  "if-modified-since",
  "if-none-match",
  "if-range",
  "range",
  "user-agent",
];

const RESPONSE_HEADERS = [
  "accept-ranges",
  "content-disposition",
  "content-encoding",
  "content-length",
  "content-range",
  "etag",
  "last-modified",
  "retry-after",
];

const HARMLESS_TYPE =
  /^(application\/(json|octet-stream|vnd\.apple\.mpegurl|x-mpegurl|dash\+xml)|audio\/[\w.+-]+|video\/[\w.+-]+|image\/[\w.+-]+|text\/(plain|vtt|event-stream))$/;

/**
 * The headers of another server's answer that may pass. Everything is served
 * under this site's address, so an answer must never run as a page or script
 * here, set cookies, or stay in a cache that other visitors share.
 */
export function cleanHeaders(from: Record<string, string | string[] | undefined>): Headers {
  const one = (name: string) => {
    const value = from[name];
    return Array.isArray(value) ? value.join(", ") : value;
  };
  const headers = new Headers();
  for (const name of RESPONSE_HEADERS) {
    const value = one(name);
    if (value !== undefined) headers.set(name, value);
  }
  const type = one("content-type");
  if (type !== undefined) {
    const essence = type.split(";")[0]!.trim().toLowerCase();
    headers.set("content-type", HARMLESS_TYPE.test(essence) ? type : "application/octet-stream");
  }
  headers.set("content-security-policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'");
  headers.set("x-content-type-options", "nosniff");
  const cache = one("cache-control") ?? "";
  const age = /(?:^|[\s,])max-age=(\d{1,9})/.exec(cache)?.[1];
  const caching = /no-store/.test(cache) ? "no-store" : age ? `private, max-age=${Math.min(Number(age), 86400)}` : "private, no-cache";
  // `no-transform`: compressing it here would mean holding all of it in memory,
  // and it may never end. The other server compresses its answers itself.
  headers.set("cache-control", `${caching}, no-transform`);
  // Signing in changes the cookie, and with it what the browser may reuse.
  headers.set("vary", "cookie, accept-encoding");
  return headers;
}

function announcement(network: string, url: string, at: number): Buffer {
  return Buffer.from(`spilled-announce\n${network}\n${url}\n${at}`);
}

function sessionCookie(headers: Record<string, string | string[] | undefined>): string | null {
  const list = headers["set-cookie"];
  for (const cookie of Array.isArray(list) ? list : list ? [list] : []) {
    const value = new RegExp(`^${SESSION_COOKIE}=([\\w.~=-]{1,1024})(?:;|$)`).exec(cookie)?.[1];
    if (value) return value;
  }
  return null;
}

/** An account as another server describes it, with only the known fields. */
function readAccount(value: unknown): JsonObject | null {
  if (!isObject(value) || typeof value.id !== "string" || typeof value.login !== "string") return null;
  return {
    id: value.id,
    login: value.login,
    displayName: typeof value.displayName === "string" ? value.displayName : value.login,
    role: value.role === "owner" ? "owner" : "member",
    disabled: value.disabled === true,
    hasPassword: value.hasPassword !== false,
    createdAt: typeof value.createdAt === "number" ? value.createdAt : 0,
  };
}

function remoteError(value: unknown): string {
  const message = isObject(value) ? value.error : null;
  return typeof message === "string" && message ? message.slice(0, 200) : "That login or password is not right.";
}

export type MeshParts = {
  accounts: Accounts;
  settings: Settings;
  routes: AccountRoutes;
  guard: Guard;
  remote: Remote;
  router: Router;
  outbound: Outbound;
  /** Where to announce this server. None: it stays out of the network. */
  hub?: string | undefined;
  tunnelUrl: () => string | null;
};

export class Mesh {
  #p: MeshParts;
  #db: Db;
  #identity: { privateKey: ReturnType<typeof createPrivateKey>; publicKey: string };
  #announcements = new AttemptLimiter(10);
  /** Servers that didn't answer, and until when to try others first. */
  #failed = new Map<string, number>();
  #timer: NodeJS.Timeout | undefined;
  #closed = false;

  constructor(parts: MeshParts) {
    this.#p = parts;
    this.#db = parts.accounts.db;
    this.#identity = this.#db.tx(() => {
      let row = this.#db.get<{ jwk: string }>("SELECT jwk FROM node_identity");
      if (!row) {
        row = { jwk: JSON.stringify(generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" })) };
        this.#db.run("INSERT INTO node_identity (id, jwk) VALUES (1, ?)", row.jwk);
      }
      const jwk = JSON.parse(row.jwk) as { x: string };
      return { privateKey: createPrivateKey({ key: jwk, format: "jwk" }), publicKey: jwk.x };
    });
    this.#db.run("DELETE FROM remote_sessions WHERE used_at < ?", seconds() - YEAR);
  }

  mount(router: Router) {
    router
      .add("/api/node/info", {
        GET: () => {
          const settings = this.#p.settings.get();
          return json({
            network: networkName(settings),
            name: settings.name,
            mode: settings.mode,
            capabilities: settings.capabilities,
            service: "spilled-server",
            key: this.#identity.publicKey,
          });
        },
      })
      .add("/api/node/announce", { POST: (request, ctx) => this.#announced(request, ctx.clientIp) })
      .add("/api/node/peers", {
        // Names only: where the servers are is nobody's business.
        GET: () =>
          json({
            network: this.network,
            peers: this.#online().map(({ network, name, mode, capabilities }) => ({ network, name, mode, capabilities })),
          }),
      });
  }

  get network(): string {
    return networkName(this.#p.settings.get());
  }

  /** The address other servers and people use, when there is one. */
  get publicUrl(): string | null {
    return this.#p.settings.get().publicUrl ?? this.#p.tunnelUrl();
  }

  #online(): Peer[] {
    return this.#db
      .all<PeerRow>("SELECT * FROM peers WHERE seen_at >= ? ORDER BY network", seconds() - PEER_TTL)
      .map(fromRow);
  }

  // ---------------------------------------------------------------- routing

  /**
   * Runs before the access guard: answers requests that belong to another
   * server, and every sign-in. Null means the request is for this server.
   */
  async route(request: Request, clientIp: string): Promise<Response | null> {
    const path = pathOf(request);
    if (!path.startsWith("/api/") && !path.startsWith("/media/")) return null;
    if (path.startsWith("/api/node/")) return null;
    if (isCrossSite(request)) return crossSiteResponse();
    if (path === "/api/login" && request.method === "POST") return this.#login(request, clientIp);
    if (request.headers.has(HOP)) return null;
    const session = this.#session(request);
    if (session) return this.#routeSession(request, clientIp, path, session);
    return this.#routeGuest(request, clientIp, path);
  }

  async #routeSession(request: Request, clientIp: string, path: string, session: RemoteSession): Promise<Response | null> {
    if (path === "/api/logout" && request.method === "POST") {
      this.#end(session);
      this.#p.outbound
        .json(session.url, "/api/logout", {
          method: "POST",
          headers: { cookie: `${SESSION_COOKIE}=${session.cookie}`, [HOP]: "1" },
          signal: AbortSignal.timeout(10_000),
        })
        // This browser is signed out here either way.
        .catch(() => {});
      return noContent([setCookie(request, REMOTE_COOKIE, "", 0), setCookie(request, SESSION_COOKIE, "", 0)]);
    }
    // Passkeys belong to the address in the browser: signing in with one is
    // about this server, and adding one for another server can't work here.
    if (path.startsWith("/api/passkey/login/")) return null;
    if (path.startsWith("/api/passkey/register/")) {
      return failure(400, "Passkeys can only be added on your own server's address.");
    }
    // The TV and the phone both have this site open, so they meet here.
    if (path.startsWith("/api/remote/")) {
      const viewer = { accountId: pairingOwner(session), role: "member" as const };
      return this.#p.router.handle(request, { viewer, clientIp });
    }
    const url = this.#urlOf(session);
    if (path !== "/api/session") return (await this.#forward(url, request, session)) ?? unreachable();

    let answer: Awaited<ReturnType<Outbound["json"]>>;
    try {
      answer = await this.#p.outbound.json(url, path, {
        method: "GET",
        headers: { cookie: `${SESSION_COOKIE}=${session.cookie}`, [HOP]: "1" },
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]),
      });
    } catch {
      return unreachable();
    }
    if (answer.status !== 200 || !isObject(answer.value)) return unreachable();
    const account = readAccount(answer.value.account);
    if (account) return json({ ...answer.value, account });
    // The other server ended the session: this browser is a visitor again.
    this.#end(session);
    const visitor = new Request(request.url, { headers: withoutCookies(request.headers) });
    const local =
      (await this.#routeGuest(visitor, clientIp, path)) ?? this.#p.routes.session({ viewer: null, clientIp });
    local.headers.append(...setCookie(request, REMOTE_COOKIE, "", 0));
    return local;
  }

  async #routeGuest(request: Request, clientIp: string, path: string): Promise<Response | null> {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    if (path !== "/api/session" && !guestAllowed(path, GUEST_CAPABILITIES)) return null;
    if (this.#p.settings.get().mode === "public" || !this.#p.accounts.any()) return null;
    if (this.#p.accounts.viewer(request)) return null;
    const peers = this.#publicPeers(clientIp);
    if (path === "/api/session") {
      const peer = peers[0];
      if (!peer) return null;
      // Known already, so there is no need to ask, or to trust the answer.
      return json({
        setup: false,
        account: null,
        mode: "public",
        guest: true,
        capabilities: peer.capabilities,
        nodeName: peer.name,
        network: peer.network,
      });
    }
    const able = peers.filter((peer) => guestAllowed(decoded(path), peer.capabilities)).slice(0, 3);
    if (!able.length) return null;
    // Everyone's visitors share this server's allowance at the other end.
    if (!this.#p.guard.guests.allow(clientIp)) return slowDown();
    for (const peer of able) {
      const answer = await this.#forward(peer.url, request, null);
      if (answer) return answer;
      if (request.signal.aborted) break;
    }
    return unreachable();
  }

  /**
   * Public servers, best first. One visitor keeps getting the same one, since
   * a stream started on one server can't continue on another.
   */
  #publicPeers(clientIp: string): Peer[] {
    const now = performance.now();
    return this.#online()
      .filter((peer) => peer.mode === "public" && peer.capabilities.search)
      .map((peer) => ({
        peer,
        down: (this.#failed.get(peer.url) ?? 0) > now ? 1 : 0,
        rank: createHash("sha256").update(`${clientIp}\n${peer.network}`).digest("hex"),
      }))
      .sort(
        (a, b) =>
          a.down - b.down ||
          Number(b.peer.capabilities.stream) - Number(a.peer.capabilities.stream) ||
          (a.rank < b.rank ? -1 : 1),
      )
      .map(({ peer }) => peer);
  }

  /** Passes one request on and streams the answer. Null: no connection. */
  async #forward(base: string, request: Request, session: RemoteSession | null): Promise<Response | null> {
    const headers: Record<string, string> = { [HOP]: "1" };
    for (const name of REQUEST_HEADERS) {
      const value = request.headers.get(name);
      if (value !== null) headers[name] = value;
    }
    if (session) headers.cookie = `${SESSION_COOKIE}=${session.cookie}`;
    const method = request.method as Dispatcher.HttpMethod;
    const body = method === "GET" || method === "HEAD" ? null : await readBody(request, MAX_UPLOAD);
    const target = request.url.slice(new URL(request.url).origin.length);
    let answer: Dispatcher.ResponseData;
    try {
      answer = await this.#p.outbound.request(base, target, { method, headers, body, signal: request.signal });
    } catch {
      if (!request.signal.aborted) this.#failed.set(base, performance.now() + FAILED_MS);
      return null;
    }
    this.#failed.delete(base);
    const { statusCode: status } = answer;
    if (session) {
      // Changing the password there gives out a new session.
      const renewed = sessionCookie(answer.headers);
      if (renewed) this.#db.run("UPDATE remote_sessions SET cookie = ? WHERE id = ?", renewed, session.id);
    }
    if (status < 200 || (status >= 300 && status < 400 && status !== 304)) {
      // A redirect would send the browser to another site.
      answer.body.destroy();
      return failure(502, "Bad answer from that server.");
    }
    const clean = cleanHeaders(answer.headers);
    if (method === "HEAD" || status === 204 || status === 205 || status === 304) {
      answer.body.resume();
      return new Response(null, { status, headers: clean });
    }
    return new Response(webStream(answer.body), { status, headers: clean });
  }

  // --------------------------------------------------------------- sessions

  #session(request: Request): RemoteSession | null {
    for (const id of cookieValues(request.headers, REMOTE_COOKIE)) {
      const session = this.#db.get<RemoteSession>("SELECT * FROM remote_sessions WHERE id = ?", id);
      if (!session) continue;
      const now = seconds();
      if (now - session.used_at > 86400) this.#db.run("UPDATE remote_sessions SET used_at = ? WHERE id = ?", now, id);
      return session;
    }
    return null;
  }

  #end(session: RemoteSession) {
    this.#db.run("DELETE FROM remote_sessions WHERE id = ?", session.id);
    this.#p.remote.forget(pairingOwner(session));
  }

  /**
   * Where a session's server is now. It may have moved, but the session only
   * follows when the new address proved it holds the same key. Otherwise
   * whoever takes over a name would be handed its users' sessions.
   */
  #urlOf(session: RemoteSession): string {
    if (!session.key) return session.url;
    const row = this.#db.get<{ url: string }>(
      "SELECT url FROM peers WHERE network = ? AND key = ?",
      session.network,
      session.key,
    );
    return row?.url ?? session.url;
  }

  /** Signing in here replaces a sign-in on another server. */
  signedInHere(request: Request, response: Response): Response {
    if (!response.ok || !cookieValues(request.headers, REMOTE_COOKIE).length) return response;
    const session = this.#session(request);
    if (session) this.#end(session);
    response.headers.append(...setCookie(request, REMOTE_COOKIE, "", 0));
    return response;
  }

  async #login(request: Request, clientIp: string): Promise<Response> {
    const input = await readObject(request, 64 * 1024);
    const [login, password] = [text(input, "login"), text(input, "password")];
    const here = async (name: string) =>
      this.signedInHere(request, await this.#p.routes.login(request, clientIp, name, password));
    const typed = login.trim().toLowerCase();
    const dot = typed.lastIndexOf(".");
    // Local logins may contain dots. Those people's passwords must not go to
    // a server that happens to be called like the end of their login.
    if (dot < 1 || dot === typed.length - 1 || this.#p.accounts.byLogin(login)) return here(login);
    const [user, network] = [typed.slice(0, dot), typed.slice(dot + 1)];
    if (network === this.network) return here(user);
    const peer = this.#online().find((p) => p.network === network);
    if (!peer || request.headers.has(HOP)) return here(login);
    return this.#remoteLogin(request, clientIp, peer, user, password);
  }

  async #remoteLogin(request: Request, clientIp: string, peer: Peer, login: string, password: string): Promise<Response> {
    if (!peer.url.startsWith("https:") && !this.#p.outbound.allowsPrivate) {
      return failure(502, `${peer.name} has no secure (https) address, so signing in to it is not possible.`);
    }
    if (!this.#p.routes.limiter.allow(clientIp)) return tooManyAttempts();
    let answer: Awaited<ReturnType<Outbound["json"]>>;
    try {
      answer = await this.#p.outbound.json(peer.url, "/api/login", {
        method: "POST",
        headers: { "content-type": "application/json", [HOP]: "1" },
        body: JSON.stringify({ login, password }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      return failure(502, `${peer.name} can't be reached right now.`);
    }
    const cookie = sessionCookie(answer.headers);
    const account = readAccount(answer.value);
    if (answer.status !== 200 || !cookie || !account) {
      return failure([401, 403, 429].includes(answer.status) ? answer.status : 502, remoteError(answer.value));
    }
    this.#p.routes.limiter.succeeded(clientIp);
    const previous = this.#session(request);
    if (previous) this.#end(previous);
    const id = randomBytes(24).toString("base64url");
    insertRemoteSession(this.#db, { id, network: peer.network, url: peer.url, key: peer.key, cookie, used_at: seconds() });
    return json(account, 200, [setCookie(request, REMOTE_COOKIE, id, YEAR), setCookie(request, SESSION_COOKIE, "", 0)]);
  }

  // ---------------------------------------------------------- announcements

  /** Announces now and every few minutes, while there is a public address. */
  start() {
    if (!this.#p.hub || this.#closed) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(async () => {
      await this.#announce();
      if (!this.#closed) this.#timer = setTimeout(() => this.start(), ANNOUNCE_EVERY_MS).unref();
    }, 0);
  }

  async #announce() {
    const hub = this.#p.hub!.replace(/\/+$/, "");
    const url = this.publicUrl;
    if (!url || url === hub) return;
    const settings = this.#p.settings.get();
    const network = networkName(settings);
    const at = seconds();
    const signature = sign(null, announcement(network, url, at), this.#identity.privateKey).toString("base64url");
    try {
      const { status, value } = await this.#p.outbound.json(hub, "/api/node/announce", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          network,
          name: settings.name,
          url,
          mode: settings.mode,
          capabilities: settings.capabilities,
          key: this.#identity.publicKey,
          at,
          signature,
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (status >= 300) console.error(`Network: the hub refused the announcement (${status}): ${remoteError(value)}`);
    } catch (error) {
      if (!this.#closed) console.error("Network: could not reach the hub:", (error as Error).message);
    }
  }

  /**
   * A server joins, or stays in, the network. It is asked back at the address
   * it gives. A server that signs keeps its name for itself.
   */
  async #announced(request: Request, clientIp: string): Promise<Response> {
    if (!this.#announcements.allow(clientIp)) return slowDown();
    const input = await readObject(request, 16 * 1024);
    const network = slug(text(input, "network"));
    const name = Array.from(text(input, "name").trim()).slice(0, 60).join("") || network;
    const mode = text(input, "mode") === "public" ? "public" : "private";
    const capabilities = parseCapabilities(input.capabilities);
    const url = parseOrigin(text(input, "url"));
    if (!network || !url) return failure(400, "Announce a network name and an https URL.");
    if (network === this.network) return failure(409, "That name belongs to the hub.");
    const key = optionalText(input, "key") ?? null;
    if (key !== null && !signedBy(key, network, url, input)) return failure(400, "The announcement's signature is not valid.");
    const taken = this.#taken(network, url, key);
    if (taken) return failure(409, taken);

    let info: unknown = null;
    try {
      info = (await this.#p.outbound.json(url, "/api/node/info", { method: "GET", signal: AbortSignal.timeout(15_000) })).value;
    } catch {
      // Refused below.
    }
    if (!isObject(info) || typeof info.network !== "string" || slug(info.network) !== network || (key !== null && info.key !== key)) {
      return failure(400, "The announced URL doesn't answer as that server.");
    }
    return this.#db.tx(() => {
      // Asked again: another announcement may have come in meanwhile.
      const now = this.#taken(network, url, key);
      if (now) return failure(409, now);
      this.#db.run("DELETE FROM peers WHERE seen_at < ?", seconds() - NAME_HELD);
      const known = this.#db.get("SELECT 1 FROM peers WHERE network = ?", network);
      const { n } = this.#db.get<{ n: number }>("SELECT count(*) AS n FROM peers")!;
      if (!known && n >= MAX_PEERS) return failure(503, "The network is full.");
      insertPeer(this.#db, { network, name, url, mode, capabilities, key, seenAt: seconds() });
      this.#failed.delete(url);
      return noContent();
    });
  }

  /** Why `network` can't be claimed, or null when it can. */
  #taken(network: string, url: string, key: string | null): string | null {
    const row = this.#db.get<PeerRow>("SELECT * FROM peers WHERE network = ?", network);
    if (!row) return null;
    const age = seconds() - row.seen_at;
    if (row.key !== null) return row.key === key || age > NAME_HELD ? null : "Another server owns that name.";
    return row.url === url || age >= PEER_TTL ? null : "Another online server already uses that name.";
  }

  close() {
    this.#closed = true;
    clearTimeout(this.#timer);
  }
}

function pairingOwner(session: RemoteSession): string {
  return `remote:${session.id}`;
}

function unreachable(): Response {
  return failure(502, "That server can't be reached right now.");
}

function decoded(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return "";
  }
}

function withoutCookies(from: Headers): Headers {
  const headers = new Headers(from);
  headers.delete("cookie");
  return headers;
}

function parseOrigin(value: string): string | null {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  const plain = !url.username && !url.password && url.pathname === "/" && !url.search;
  return plain && (url.protocol === "https:" || url.protocol === "http:") ? url.origin : null;
}

function signedBy(key: string, network: string, url: string, input: JsonObject): boolean {
  const { at, signature } = input;
  if (typeof at !== "number" || !Number.isSafeInteger(at) || typeof signature !== "string") return false;
  if (Math.abs(seconds() - at) > SIGNATURE_AGE) return false;
  try {
    const publicKey = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: key }, format: "jwk" });
    return verify(null, announcement(network, url, at), publicKey, Buffer.from(signature, "base64url"));
  } catch {
    return false;
  }
}

export function insertPeer(db: Db, peer: Peer) {
  db.run(
    `INSERT INTO peers (network, name, url, mode, capabilities, key, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO UPDATE SET name = excluded.name, url = excluded.url, mode = excluded.mode,
       capabilities = excluded.capabilities, key = excluded.key, seen_at = excluded.seen_at`,
    peer.network,
    peer.name,
    peer.url,
    peer.mode,
    JSON.stringify(peer.capabilities),
    peer.key,
    peer.seenAt,
  );
}

/** False when a session with this id already exists. */
export function insertRemoteSession(db: Db, s: RemoteSession): boolean {
  return (
    db.run(
      `INSERT INTO remote_sessions (id, network, url, key, cookie, used_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT DO NOTHING`,
      s.id,
      s.network,
      s.url,
      s.key,
      s.cookie,
      s.used_at,
    ) > 0
  );
}
