/** Decides who may use which path before any handler runs. */
import type { Accounts } from "./accounts.ts";
import { crossSiteResponse, failure, isCrossSite, pathOf } from "./http.ts";
import { GuestLimiter } from "./limits.ts";
import type { Capabilities, Settings } from "./settings.ts";
import type { RequestContext } from "./types.ts";

const ALWAYS_OPEN = new Set([
  "/api/session",
  "/api/login",
  "/api/logout",
  "/api/setup",
  "/api/status",
  // The phone remote proves itself with its pairing token.
  "/api/remote/command",
  "/api/remote/state",
  "/api/remote/watch",
  "/api/node/info",
  "/api/node/peers",
  "/api/node/announce",
  "/api/passkey/login/options",
  "/api/passkey/login/verify",
]);

const SEARCH = [
  "/api/search",
  "/api/discover",
  "/api/feeds",
  "/api/titles/",
  "/api/tmdb/",
  "/api/person/",
  "/api/providers",
  "/api/image",
];
const STREAM = ["/api/stream", "/api/subtitles"];

/** Pages and their files hold nobody's data; the API and media files do. */
export function isGuarded(path: string): boolean {
  return /^\/+(api|media)(\/|$)/i.test(path);
}

export function alwaysOpen(path: string): boolean {
  return ALWAYS_OPEN.has(path) || !isGuarded(path);
}

/** What a guest on a public node may use, by capability. */
export function guestAllowed(path: string, caps: Capabilities): boolean {
  const startsWithAny = (list: string[]) => list.some((p) => path.startsWith(p));
  const play = path.startsWith("/api/titles/") && path.endsWith("/play");
  return (
    (caps.search && startsWithAny(SEARCH) && !play) ||
    (caps.stream && (startsWithAny(STREAM) || play)) ||
    (caps.library && (path === "/api/node/library" || path.startsWith("/media/"))) ||
    (caps.relay && path === "/api/node/relay")
  );
}

export function ownerOnly(path: string): boolean {
  return path.startsWith("/api/admin/");
}

/** `response` is set when the request stops here. */
export type Guarded = { response: Response | null; ctx: RequestContext };

export class Guard {
  readonly guests = new GuestLimiter();
  #accounts: Accounts;
  #settings: Settings;

  constructor(accounts: Accounts, settings: Settings) {
    this.#accounts = accounts;
    this.#settings = settings;
  }

  check(request: Request, clientIp: string): Guarded {
    const ctx: RequestContext = { viewer: this.#accounts.viewer(request), clientIp };
    return { ctx, response: this.#refuse(request, ctx) };
  }

  #refuse(request: Request, ctx: RequestContext): Response | null {
    let path = pathOf(request);
    if (path.includes("%")) {
      // Decide on the decoded path, so no spelling of an address slips past.
      try {
        path = decodeURIComponent(path);
      } catch {
        return failure(400, "That address is not valid.");
      }
    }
    if (!isGuarded(path)) return null;
    if (isCrossSite(request)) return crossSiteResponse();
    if (alwaysOpen(path)) return null;
    if (ctx.viewer) {
      if (ownerOnly(path) && ctx.viewer.role !== "owner") return failure(403, "Only the node owner can do this.");
      return null;
    }
    if (!this.#accounts.any()) return failure(401, "Create the owner account first.", { setup: true });
    const settings = this.#settings.get();
    if (settings.mode === "public" && guestAllowed(path, settings.capabilities)) {
      return this.guests.allow(ctx.clientIp) ? null : slowDown();
    }
    return failure(401, "Sign in to continue.", { login: true });
  }
}

export function slowDown(): Response {
  return failure(429, "Slow down a little.", {}, { "retry-after": "1" });
}
