#!/usr/bin/env node
/** `spilled-data import <folder> [--dry-run]` and `spilled-data export <new folder>`. */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadEnvFiles, optionsFromEnv } from "./config.ts";
import { exportTo } from "./export.ts";
import { importInto } from "./import.ts";
import { readLegacyFolder } from "./legacy.ts";
import { ImportError, readRustFolder } from "./snapshot.ts";

const USAGE = `Usage:
  spilled-data import <folder> [--dry-run]   copy an older server's data into this one
  spilled-data export <new folder>           write this server's data for the Rust server

This server's data folder is SPILLED_DATA_PATH (default: data).
<folder> holds accounts.json (Rust server) or node.db (first version). It is only read.`;

function main(args: string[]): number {
  const flags = args.filter((arg) => arg.startsWith("--"));
  const [command, given, ...rest] = args.filter((arg) => !arg.startsWith("--"));
  const dryRun = flags.includes("--dry-run");
  const known = command === "import" ? ["--dry-run"] : [];
  if ((command !== "import" && command !== "export") || !given || rest.length || flags.some((f) => !known.includes(f))) {
    console.error(USAGE);
    return 2;
  }
  loadEnvFiles();
  const target = resolve(optionsFromEnv().dataPath);
  const folder = resolve(given);
  try {
    if (command === "export") {
      const counts = exportTo(target, folder);
      console.log(`Written to ${folder}:`);
      for (const [kind, count] of Object.entries(counts)) console.log(`  ${kind.padEnd(26)}${count}`);
      return 0;
    }
    if (target === folder) throw new ImportError("SPILLED_DATA_PATH must be a different folder than the one to import.");
    const rust = existsSync(join(folder, "accounts.json"));
    if (!rust && !existsSync(join(folder, "node.db"))) throw new ImportError(`${folder} has neither accounts.json nor node.db in it.`);
    const { counts, notes } = importInto(target, rust ? readRustFolder(folder) : readLegacyFolder(folder), { dryRun });
    console.log(`${dryRun ? "Dry run, nothing was changed. This would happen" : "Imported"} (${rust ? "Rust server" : "first version"} → ${target}):`);
    console.log(`  ${"".padEnd(26)}${["found", "new", "changed"].map((h) => h.padStart(9)).join("")}`);
    for (const [kind, { found, added, updated }] of Object.entries(counts)) {
      console.log(`  ${kind.padEnd(26)}${[found, added, updated].map((n) => String(n).padStart(9)).join("")}`);
    }
    for (const note of notes) console.log(`- ${note}`);
    return 0;
  } catch (error) {
    if (!(error instanceof ImportError)) throw error;
    console.error(error.message);
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
