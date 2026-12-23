import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AccountRoutes } from "./account-routes.ts";
import { Accounts, validLogin } from "./accounts.ts";
import type { CoreOptions } from "./config.ts";
import { Db } from "./db.ts";
import { Guard, type Guarded } from "./guard.ts";
import { errorResponse, json, pathOf, Router } from "./http.ts";
import { Mesh } from "./mesh.ts";
import { Outbound } from "./outbound.ts";
import { Passkeys } from "./passkey.ts";
import { Profiles } from "./profiles.ts";
import { type LocalAddress, Remote } from "./remote.ts";
import { Settings } from "./settings.ts";
import { Tunnel } from "./tunnel.ts";
import type { RequestContext, Service } from "./types.ts";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };

const RELINK_FIRST_MS = 20_000;
const RELINK_EVERY_MS = 24 * 3600 * 1000;

export type Core = Service & {
  /**
   * The server network, and every sign-in. Runs before the guard: null means
   * the request is for this server.
   */
  route(request: Request, clientIp: string): Promise<Response | null>;
  /** The access guard: who is asking, and an answer when they may not. */
  guard(request: Request, clientIp: string): Guarded;
  /**
   * Whether visitors without an account may see the library: the server is
   * public and its owner shares it. Read again on every call.
   */
  guestsSeeLibrary(): boolean;
  /** Call with `server.address()` once connections are accepted; starts background work. */
  listening(local: LocalAddress): void;
};

export async function createCore(options: CoreOptions): Promise<Core> {
  const db = new Db(join(options.dataPath, "core.db"));
  const accounts = new Accounts(db);
  const settings = new Settings(db, options.settings ?? {});
  await seedAccounts(accounts, options);

  const guard = new Guard(accounts, settings);
  const profiles = new Profiles(accounts, options.relink);
  const tunnel = new Tunnel();
  const outbound = new Outbound(options.outbound);
  const remote = new Remote({ receiver: options.receiver });
  const router = new Router();
  const routes = new AccountRoutes(accounts, settings, () => mesh.start());
  const mesh = new Mesh({
    accounts,
    settings,
    routes,
    guard,
    remote,
    router,
    outbound,
    hub: options.hub,
    tunnelUrl: () => tunnel.url,
  });
  router
    .add("/health/live", { GET: () => json({ service: "spilled-server", status: "alive" }) })
    .add("/api/status", {
      GET: () => {
        const { name, mode } = settings.get();
        return json({
          service: "spilled-server",
          version,
          nodeName: name,
          mode,
          publicUrl: mesh.publicUrl,
          tunnelError: tunnel.error,
        });
      },
    });
  for (const part of [routes, new Passkeys(accounts, settings), profiles, remote, mesh]) part.mount(router);

  let relinkTimer: NodeJS.Timeout | undefined;
  const relinkLater = (delay: number) => {
    relinkTimer = setTimeout(async () => {
      try {
        const result = await profiles.relink();
        if (result) console.log(`Linked ${result.linked} saved titles across sites (${result.updated} updated).`);
      } catch (error) {
        console.error("Linking saved titles failed:", error);
      }
      relinkLater(RELINK_EVERY_MS);
    }, delay);
    relinkTimer.unref();
  };

  return {
    guard: (request, clientIp) => guard.check(request, clientIp),
    async route(request, clientIp) {
      try {
        return await mesh.route(request, clientIp);
      } catch (error) {
        return errorResponse(error);
      }
    },
    async handle(request, ctx) {
      const response = await router.handle(request, ctx);
      const signsIn = request.method === "POST" && pathOf(request) === "/api/passkey/login/verify";
      return response && signsIn ? mesh.signedInHere(request, response) : response;
    },
    guestsSeeLibrary() {
      const { mode, capabilities } = settings.get();
      return mode === "public" && capabilities.library;
    },
    listening(local) {
      remote.listening(local);
      if (!accounts.any()) console.log("No accounts yet: open the site to create the owner account.");
      if (options.relink) relinkLater(RELINK_FIRST_MS);
      tunnel.start(options.tunnel, local.port, accounts.any(), () => mesh.start());
      mesh.start();
    },
    async close() {
      clearTimeout(relinkTimer);
      mesh.close();
      tunnel.stop();
      remote.close();
      await outbound.close();
      db.close();
    },
  };
}

async function seedAccounts(accounts: Accounts, options: CoreOptions) {
  if (options.adminPassword && !accounts.any()) {
    await accounts.create(
      { login: "admin", displayName: "Admin", password: options.adminPassword, role: "owner" },
      () => !accounts.any(),
    );
  }
  const verifier = options.verifier;
  if (verifier && validLogin(verifier.login) && Array.from(verifier.password).length >= 8) {
    // Never the first account: that one must be an owner.
    const missing = () => accounts.any() && !accounts.all().some((a) => a.login === verifier.login);
    if (missing()) await accounts.create({ ...verifier, displayName: "Verifier", role: "member" }, missing);
  }
}

/**
 * One function for the whole server, in the order the plan fixes: routing to
 * other servers, the guard, the services, then the pages. Pages that load data
 * while rendering should send those requests through it too, with the visitor's
 * cookie, so the same checks apply.
 */
export function createPipeline(parts: {
  core: Core;
  services?: Service[];
  pages?: (request: Request, ctx: RequestContext) => Promise<Response>;
}): (request: Request, clientIp: string) => Promise<Response> {
  const services = [parts.core, ...(parts.services ?? [])];
  return async (request, clientIp) => {
    try {
      const elsewhere = await parts.core.route(request, clientIp);
      if (elsewhere) return elsewhere;
      const { response, ctx } = parts.core.guard(request, clientIp);
      if (response) return response;
      for (const service of services) {
        const answer = await service.handle(request, ctx);
        if (answer) return answer;
      }
      if (parts.pages) return await parts.pages(request, ctx);
      return json({ error: "Not found." }, 404);
    } catch (error) {
      return errorResponse(error);
    }
  };
}
