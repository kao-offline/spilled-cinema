/**
 * Passwords: argon2id for new ones, plus the scrypt parameters the first Node
 * version stored. Both kinds arrive through the importer and keep working.
 */
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { HttpError } from "./http.ts";

export type ScryptSecret = { salt: string; key: string; N: number; r: number; p: number; keyLength: number };
/** An argon2id PHC string, or scrypt parameters. */
export type Secret = string | ScryptSecret;

/** One hash takes 64 MiB, so only a few run at a time and the queue is short. */
const MAX_RUNNING = 2;
const MAX_WAITING = 32;
let running = 0;
const waiting: (() => void)[] = [];

async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_RUNNING) {
    if (waiting.length >= MAX_WAITING) throw new HttpError(503, "The server is busy. Try again in a moment.", { "retry-after": "5" });
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else {
    running++;
  }
  try {
    return await work();
  } finally {
    // The slot passes straight to the next in line.
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

export function hashPassword(password: string): Promise<string> {
  // 64 MiB, 3 passes: the same cost as the Rust server. 2 is argon2id.
  return exclusive(() => hash(password, { algorithm: 2, memoryCost: 65536, timeCost: 3, parallelism: 1, outputLen: 32 }));
}

export async function verifyPassword(password: string, secret: Secret): Promise<boolean> {
  try {
    if (typeof secret === "string") return await exclusive(() => verify(secret, password));
    const expected = Buffer.from(secret.key, "base64url");
    const { N, r, p, keyLength } = secret;
    const actual = await exclusive(
      () =>
        new Promise<Buffer>((resolve, reject) => {
          // The first version passed the salt text itself, not its decoded bytes.
          scrypt(password, secret.salt, keyLength, { N, r, p, maxmem: 256 * N * r + 1024 * 1024 }, (error, key) =>
            error ? reject(error) : resolve(key),
          );
        }),
    );
    return actual.length > 0 && actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // A damaged hash never matches.
    return false;
  }
}

let decoy: Promise<string> | undefined;

/** Spends the time of a real check, so answers don't reveal which logins exist. */
export async function verifyNothing(password: string): Promise<false> {
  decoy ??= hashPassword(randomBytes(16).toString("hex"));
  await verifyPassword(password, await decoy);
  return false;
}

export function isSecret(value: unknown): value is Secret {
  if (typeof value === "string") return value.startsWith("$argon2");
  if (typeof value !== "object" || value === null) return false;
  const s = value as Record<string, unknown>;
  return typeof s.salt === "string" && typeof s.key === "string" && [s.N, s.r, s.p, s.keyLength].every(Number.isSafeInteger);
}
