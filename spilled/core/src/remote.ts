/**
 * The phone remote. A TV pairs and shows a QR code; the phone opens
 * `/remote?token=…` and posts commands. The TV holds one event stream for the
 * commands and the phone holds one for what is playing, so nothing polls.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createSocket } from "node:dgram";
import { isIP } from "node:net";
import { renderSVG } from "uqr";
import { Channel } from "./events.ts";
import {
  failure,
  HttpError,
  isHttps,
  json,
  noContent,
  optionalText,
  readJson,
  readObject,
  requestHost,
  type Router,
  text,
} from "./http.ts";
import { REMOTE_PAGE, REMOTE_SCRIPT } from "./remote-page.ts";
import type { Json } from "./types.ts";

const ACTIONS = new Set([
  "up",
  "down",
  "left",
  "right",
  "confirm",
  "back",
  "home",
  "playPause",
  "fullscreen",
  "mute",
  "captions",
  "volumeUp",
  "volumeDown",
  "seekBack",
  "seekForward",
  "next",
  "phone",
]);

export type LocalAddress = { address: string; port: number };

/** One account's TVs and phones. Nobody else's commands reach them. */
type Pairing = { token: string; state: Json; screens: Channel; phones: Channel };

export type RemoteOptions = {
  /** Health address of the infrared receiver service, when there is one. */
  receiver?: { url: string; port: number } | undefined;
};

export class Remote {
  #pairings = new Map<string, Pairing>();
  #local: LocalAddress = { address: "127.0.0.1", port: 3030 };
  #options: RemoteOptions;

  constructor(options: RemoteOptions = {}) {
    this.#options = options;
  }

  listening(local: LocalAddress) {
    this.#local = local;
  }

  close() {
    for (const pairing of this.#pairings.values()) end(pairing);
    this.#pairings.clear();
  }

  mount(router: Router) {
    const token = (request: Request) => new URL(request.url).searchParams.get("token");
    router
      .add("/remote", { GET: () => page() })
      .add("/api/remote/session", {
        POST: (request, ctx) => {
          if (!ctx.viewer) return failure(401, "Sign in first.");
          return this.pair(request, ctx.viewer.accountId);
        },
        GET: async (request) => json(await this.#session(request, this.#find(token(request)))),
      })
      .add("/api/remote/events", { GET: (request) => this.#find(token(request)).screens.open() })
      .add("/api/remote/watch", {
        GET: (request) => {
          const pairing = this.#find(token(request));
          return pairing.phones.open({ name: "state", data: pairing.state });
        },
      })
      .add("/api/remote/command", { POST: (request) => this.#command(request) })
      .add("/api/remote/state", {
        GET: (request) => json(this.#find(token(request)).state),
        POST: async (request) => {
          const pairing = this.#find(token(request));
          const state = await readJson(request, 16 * 1024);
          if (JSON.stringify(state) !== JSON.stringify(pairing.state)) {
            pairing.state = state;
            pairing.phones.send("state", state);
          }
          return noContent();
        },
      })
      .add("/api/remote/qr.svg", {
        GET: async (request) => {
          const { url } = await this.#session(request, this.#find(token(request)));
          return new Response(renderSVG(url, { border: 1 }), {
            headers: { "content-type": "image/svg+xml", "cache-control": "no-store" },
          });
        },
      })
      .add("/api/remote/receiver", { GET: () => this.#receiver() });
  }

  /** Gives `owner` a pairing token, or the one it already has. */
  async pair(request: Request, owner: string): Promise<Response> {
    let pairing = this.#pairings.get(owner);
    if (!pairing || new URL(request.url).searchParams.has("fresh")) {
      if (pairing) end(pairing);
      pairing = { token: randomBytes(16).toString("hex"), state: null, screens: new Channel(), phones: new Channel() };
      this.#pairings.set(owner, pairing);
    }
    return json(await this.#session(request, pairing));
  }

  /** Ends a pairing, for example when a sign-in ends. */
  forget(owner: string) {
    const pairing = this.#pairings.get(owner);
    if (pairing) end(pairing);
    this.#pairings.delete(owner);
  }

  #find(token: string | null | undefined): Pairing {
    for (const pairing of this.#pairings.values()) if (token && same(pairing.token, token)) return pairing;
    throw new HttpError(401, "Pair this phone again from the Remote page.");
  }

  async #session(request: Request, { token }: Pairing) {
    const host = requestHost(request);
    const name = host.replace(/:\d+$/, "");
    if (name !== "localhost" && name !== "127.0.0.1" && name !== "[::1]") {
      // The TV reached the server under this address, so the phone can too.
      return { token, url: `${isHttps(request) ? "https" : "http"}://${host}/remote?token=${token}`, lan: true };
    }
    const lan = await lanAddress(this.#local.address);
    const address = lan ? (isIP(lan) === 6 ? `[${lan}]` : lan) : "127.0.0.1";
    return { token, url: `http://${address}:${this.#local.port}/remote?token=${token}`, lan: lan !== null };
  }

  async #command(request: Request): Promise<Response> {
    const input = await readObject(request, 16 * 1024);
    const pairing = this.#find(optionalText(input, "token"));
    let command: Json;
    switch (text(input, "kind")) {
      case "action": {
        const action = optionalText(input, "action") ?? "";
        if (!ACTIONS.has(action)) return failure(400, "Unknown remote action.");
        if (action === "phone") {
          pairing.screens.send("phone", {});
          return noContent();
        }
        command = { kind: "action", action };
        break;
      }
      case "text": {
        const typed = optionalText(input, "text") ?? "";
        const length = Array.from(typed).length;
        if (length < 1 || length > 200) return failure(400, "Text must be 1–200 characters.");
        command = { kind: "text", text: typed };
        break;
      }
      default:
        return failure(400, "Command kind must be action or text.");
    }
    // No TV listening is not the phone's mistake; it just has no effect.
    return json({ delivered: pairing.screens.send("command", command) > 0 });
  }

  /** Whether the infrared receiver service on this network answers. */
  async #receiver(): Promise<Response> {
    const { url, port } = this.#options.receiver ?? { url: "http://127.0.0.1:8765/health", port: 8765 };
    const started = performance.now();
    let reachable = false;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      reachable = response.ok;
      await response.body?.cancel();
    } catch {
      // Not there.
    }
    return json({ port, reachable, latencyMs: reachable ? Math.round(performance.now() - started) : null });
  }
}

function end(pairing: Pairing) {
  pairing.screens.close();
  pairing.phones.close();
}

export function same(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Where phones on the network find a server bound to `address`, or null. */
export async function lanAddress(address: string): Promise<string | null> {
  if (address === "::1" || address.startsWith("127.")) return null;
  if (address !== "0.0.0.0" && address !== "::") return address;
  // Connecting a UDP socket sends nothing; it only picks a route.
  const socket = createSocket("udp4");
  try {
    return await new Promise<string | null>((resolve) => {
      socket.once("error", () => resolve(null));
      socket.connect(9, "192.0.2.1", () => resolve(socket.address().address));
    });
  } finally {
    socket.close();
  }
}

const SCRIPT_HASH = createHash("sha256").update(REMOTE_SCRIPT).digest("base64");

function page(): Response {
  return new Response(REMOTE_PAGE, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-cache",
      // The address holds the pairing token.
      "referrer-policy": "same-origin",
      "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${SCRIPT_HASH}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    },
  });
}
