/** Opens a free Cloudflare quick tunnel, when `SPILLED_TUNNEL=cloudflared`. */
import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";

export type TunnelOptions = { kind: string; binary?: string | undefined };

export class Tunnel {
  url: string | null = null;
  error: string | null = null;
  #child: ChildProcess | undefined;

  start(options: TunnelOptions | undefined, port: number, hasAccounts: boolean, opened: () => void) {
    if (!options) return;
    if (options.kind !== "cloudflared") return this.#fail(`Unknown SPILLED_TUNNEL value "${options.kind}"; use cloudflared.`);
    if (!hasAccounts) return this.#fail("Not opening a public tunnel before an owner account exists. Finish setup first.");
    const child = spawn(options.binary || "cloudflared", ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${port}`], {
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
    });
    this.#child = child;
    child.on("error", (error) => this.#fail(`Could not start cloudflared (${error.message}). Install it or set SPILLED_CLOUDFLARED.`));
    child.on("exit", () => (this.url = null));
    createInterface({ input: child.stderr }).on("line", (line) => {
      const url = /https:\/\/[\w-]+\.trycloudflare\.com/.exec(line)?.[0];
      if (!url || url === this.url) return;
      this.url = url;
      console.log(`Public URL: ${url}`);
      opened();
    });
  }

  stop() {
    this.#child?.kill();
  }

  #fail(message: string) {
    this.error = message;
    console.error(message);
  }
}
