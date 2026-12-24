import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packageRoot = resolve(repoRoot, "apps/server-windows");
const payloadRoot = resolve(packageRoot, "server");
await rm(payloadRoot, { recursive: true, force: true });
await mkdir(payloadRoot, { recursive: true });
await cp(resolve(repoRoot, "apps/server/dist"), payloadRoot, { recursive: true });
const webRoot = resolve(repoRoot, "spilled/app");
const webPayloadRoot = resolve(payloadRoot, "web");
await mkdir(webPayloadRoot, { recursive: true });
await cp(resolve(webRoot, "build"), resolve(webPayloadRoot, "build"), { recursive: true });
await writeFile(resolve(webPayloadRoot, "build", "package.json"), '{"type":"module"}\n');
await mkdir(resolve(webPayloadRoot, "server"), { recursive: true });
await build({
  entryPoints: [resolve(webRoot, "server/index.ts")],
  outfile: resolve(webPayloadRoot, "server/index.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
});
await cp(resolve(repoRoot, "apps/icon-dark-rounded.png"), resolve(packageRoot, "icon.png"));
console.log("Prepared the self-contained Windows server and web-app payload.");
