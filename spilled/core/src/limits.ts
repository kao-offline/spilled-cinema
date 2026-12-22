/** Rate limits per address, kept in memory. */
import { ipKey } from "./http.ts";

const MAX_TRACKED = 10_000;

/** After `max` attempts from one address, more wait out the minute. */
export class AttemptLimiter {
  #max: number;
  #attempts = new Map<string, { since: number; count: number }>();

  constructor(max = 5) {
    this.#max = max;
  }

  /**
   * Counts an attempt before the password is checked, so many guesses sent at
   * once can't all slip in ahead of the first failure.
   */
  allow(ip: string): boolean {
    const key = ipKey(ip);
    const now = performance.now();
    let entry = this.#attempts.get(key);
    if (!entry || now - entry.since > 60_000) {
      if (this.#attempts.size >= MAX_TRACKED) this.#forget(now);
      entry = { since: now, count: 0 };
      this.#attempts.set(key, entry);
    }
    if (entry.count >= this.#max) return false;
    entry.count++;
    return true;
  }

  succeeded(ip: string) {
    this.#attempts.delete(ipKey(ip));
  }

  #forget(now: number) {
    for (const [key, entry] of this.#attempts) if (now - entry.since > 60_000) this.#attempts.delete(key);
    if (this.#attempts.size >= MAX_TRACKED) this.#attempts.delete(this.#attempts.keys().next().value!);
  }
}

/** Guests: 20 requests a second sustained, in bursts of up to 300. */
export class GuestLimiter {
  #buckets = new Map<string, { at: number; tokens: number }>();

  allow(ip: string): boolean {
    const key = ipKey(ip);
    const now = performance.now();
    let bucket = this.#buckets.get(key);
    if (!bucket) {
      if (this.#buckets.size >= MAX_TRACKED) this.#forget(now);
      bucket = { at: now, tokens: 300 };
      this.#buckets.set(key, bucket);
    }
    bucket.tokens = Math.min(300, bucket.tokens + ((now - bucket.at) / 1000) * 20);
    bucket.at = now;
    if (bucket.tokens < 1) return false;
    bucket.tokens--;
    return true;
  }

  #forget(now: number) {
    // A bucket this old is full again, so dropping it changes nothing.
    for (const [key, bucket] of this.#buckets) if (now - bucket.at > 15_000) this.#buckets.delete(key);
    if (this.#buckets.size >= MAX_TRACKED) this.#buckets.delete(this.#buckets.keys().next().value!);
  }
}
