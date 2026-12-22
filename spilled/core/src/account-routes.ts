/** Sign-in, setup, your own password, and the owner's admin routes. */
import { type Account, type Accounts, publicAccount, SESSION_COOKIE, seconds, validLogin } from "./accounts.ts";
import {
  failure,
  HttpError,
  json,
  noContent,
  optionalFlag,
  optionalText,
  readObject,
  type Router,
  setCookie,
  text,
} from "./http.ts";
import { AttemptLimiter } from "./limits.ts";
import { hashPassword, verifyNothing, verifyPassword } from "./password.ts";
import { networkName, parseSettings, type Settings } from "./settings.ts";
import type { RequestContext } from "./types.ts";

const SMALL = 64 * 1024;

function newLogin(input: string): string {
  const login = input.trim().toLowerCase();
  if (!validLogin(login)) {
    throw new HttpError(400, "Use 2–40 letters, digits, dots, dashes or underscores for the login.");
  }
  return login;
}

function newPassword(password: string): string {
  if (Array.from(password).length < 8) throw new HttpError(400, "Use a password of at least 8 characters.");
  return password;
}

/** The guard already checked this; owner routes check again on their own. */
export function requireOwner(ctx: RequestContext) {
  if (!ctx.viewer) throw new HttpError(401, "Sign in first.");
  if (ctx.viewer.role !== "owner") throw new HttpError(403, "Only the node owner can do this.");
}

export function tooManyAttempts(): Response {
  return failure(429, "Too many attempts. Wait a minute and try again.", {}, { "retry-after": "60" });
}

export class AccountRoutes {
  readonly limiter = new AttemptLimiter();
  #accounts: Accounts;
  #settings: Settings;
  #settingsChanged: () => void;

  constructor(accounts: Accounts, settings: Settings, settingsChanged: () => void) {
    this.#accounts = accounts;
    this.#settings = settings;
    this.#settingsChanged = settingsChanged;
  }

  mount(router: Router) {
    router
      .add("/api/session", { GET: (_, ctx) => this.session(ctx) })
      .add("/api/login", {
        POST: async (request, ctx) => {
          const input = await readObject(request, SMALL);
          return this.login(request, ctx.clientIp, text(input, "login"), text(input, "password"));
        },
      })
      .add("/api/logout", { POST: (request) => noContent([setCookie(request, SESSION_COOKIE, "", 0)]) })
      .add("/api/setup", { POST: (request) => this.setup(request) })
      .add("/api/account/password", { POST: (request, ctx) => this.changePassword(request, ctx) })
      .add("/api/admin/accounts", {
        GET: (_, ctx) => {
          requireOwner(ctx);
          return json(this.#accounts.all().map(publicAccount));
        },
        POST: (request, ctx) => this.create(request, ctx),
      })
      .add("/api/admin/accounts/:id", {
        PATCH: (request, ctx, id) => this.update(request, ctx, id!),
        DELETE: (_, ctx, id) => this.remove(ctx, id!),
      })
      .add("/api/admin/settings", {
        GET: (_, ctx) => {
          requireOwner(ctx);
          return json(this.#settings.get());
        },
        PUT: async (request, ctx) => {
          requireOwner(ctx);
          this.#settings.set(parseSettings(await readObject(request, SMALL)));
          this.#settingsChanged();
          return noContent();
        },
      });
  }

  session(ctx: RequestContext): Response {
    const settings = this.#settings.get();
    const account = ctx.viewer && this.#accounts.byId(ctx.viewer.accountId);
    return json({
      setup: !this.#accounts.any(),
      account: account ? publicAccount(account) : null,
      mode: settings.mode,
      guest: !account && settings.mode === "public",
      capabilities: settings.capabilities,
      nodeName: settings.name,
      network: networkName(settings),
    });
  }

  async login(request: Request, clientIp: string, login: string, password: string): Promise<Response> {
    if (!this.limiter.allow(clientIp)) return tooManyAttempts();
    const account = this.#accounts.byLogin(login);
    const right =
      account && !account.disabled && account.password !== null
        ? await verifyPassword(password, account.password)
        : await verifyNothing(password);
    if (!account || !right) return failure(401, "That login or password is not right.");
    this.limiter.succeeded(clientIp);
    return json(publicAccount(account), 200, [this.#accounts.cookie(request, account)]);
  }

  /** Creates the first owner. Only works while no account exists. */
  async setup(request: Request): Promise<Response> {
    const input = await readObject(request, SMALL);
    const login = newLogin(text(input, "login"));
    const password = newPassword(text(input, "password"));
    const displayName = optionalText(input, "displayName");
    const isNew = () => !this.#accounts.any();
    const account = isNew()
      ? await this.#accounts.create({ login, password, displayName, role: "owner" }, isNew)
      : null;
    if (!account) return failure(409, "This node is already set up.");
    return json(publicAccount(account), 200, [this.#accounts.cookie(request, account)]);
  }

  /** Changes your own password and signs out your other devices. */
  async changePassword(request: Request, ctx: RequestContext): Promise<Response> {
    const me = ctx.viewer && this.#accounts.byId(ctx.viewer.accountId);
    if (!me) return failure(401, "Sign in first.");
    const input = await readObject(request, SMALL);
    const password = newPassword(text(input, "password"));
    if (me.password !== null) {
      // A stolen session must not allow endless guesses at the password.
      const attempt = `password:${me.id}`;
      if (!this.limiter.allow(attempt)) return tooManyAttempts();
      const current = optionalText(input, "current");
      if (current === undefined || !(await verifyPassword(current, me.password))) {
        return failure(401, "Your current password is not right.");
      }
      this.limiter.succeeded(attempt);
    }
    const secret = await hashPassword(password);
    const updated = this.#accounts.db.durable(() => {
      const account = this.#accounts.byId(me.id);
      if (!account) return null;
      const next: Account = { ...account, password: secret, sessionsAfter: seconds() };
      this.#accounts.update(next);
      return next;
    });
    if (!updated) return failure(404, "Account vanished.");
    return noContent([this.#accounts.cookie(request, updated)]);
  }

  async create(request: Request, ctx: RequestContext): Promise<Response> {
    requireOwner(ctx);
    const input = await readObject(request, SMALL);
    const login = newLogin(text(input, "login"));
    const password = newPassword(text(input, "password"));
    const displayName = optionalText(input, "displayName");
    const role = optionalFlag(input, "owner") ? "owner" : "member";
    const free = () => !this.#accounts.all().some((a) => a.login === login);
    const account = free() ? await this.#accounts.create({ login, password, displayName, role }, free) : null;
    return account ? json(publicAccount(account), 201) : failure(409, "That login is taken.");
  }

  async update(request: Request, ctx: RequestContext, id: string): Promise<Response> {
    requireOwner(ctx);
    const input = await readObject(request, SMALL);
    const password = optionalText(input, "password");
    const disabled = optionalFlag(input, "disabled");
    const owner = optionalFlag(input, "owner");
    const displayName = optionalText(input, "displayName")?.trim();
    const secret = password === undefined ? undefined : await hashPassword(newPassword(password));
    this.#accounts.db.durable(() => {
      const accounts = this.#accounts.all();
      const account = accounts.find((a) => a.id === id);
      if (!account) throw new HttpError(404, "Unknown account.");
      const active = accounts.filter((a) => a.role === "owner" && !a.disabled).length;
      const demoting = account.role === "owner" && (owner === false || disabled === true);
      if (demoting && active <= 1) throw new HttpError(400, "Keep at least one active owner.");
      if (disabled === true && ctx.viewer!.accountId === id) throw new HttpError(400, "You cannot disable yourself.");
      if (secret !== undefined) {
        account.password = secret;
        account.sessionsAfter = seconds();
      }
      if (disabled !== undefined) account.disabled = disabled;
      if (owner !== undefined) account.role = owner ? "owner" : "member";
      if (displayName) account.displayName = Array.from(displayName).slice(0, 40).join("");
      this.#accounts.update(account);
    });
    return noContent();
  }

  remove(ctx: RequestContext, id: string): Response {
    requireOwner(ctx);
    if (ctx.viewer!.accountId === id) return failure(400, "You cannot delete yourself.");
    this.#accounts.db.durable(() => {
      const owners = this.#accounts.all().filter((a) => a.role === "owner");
      if (owners.length <= 1 && owners.some((a) => a.id === id)) throw new HttpError(400, "Keep at least one owner.");
      this.#accounts.remove(id);
    });
    return noContent();
  }
}
