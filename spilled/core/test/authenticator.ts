import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import type { Browser } from "./helpers.ts";

export const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest();

export function cbor(value: unknown): Buffer {
  const head = (major: number, n: number) =>
    n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  if (typeof value === "number") return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === "string") return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]);
  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value]);
  const entries = [...(value as Map<unknown, unknown>)];
  return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, v]) => [cbor(k), cbor(v)])]);
}

/** A phone or security key holding one passkey. */
export class Authenticator {
  id = randomBytes(20);
  counter: number;
  keys = generateKeyPairSync("ec", { namedCurve: "P-256" });
  constructor(counter = 1) {
    this.counter = counter;
  }

  #auth(rp: string, flags: number, extra = Buffer.alloc(0)) {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    return Buffer.concat([sha256(rp), Buffer.from([flags]), counter, extra]);
  }

  clientData(type: string, challenge: string, origin: string) {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  }

  create(options: any, origin = "https://cinema.test", algorithm = -7) {
    const jwk = this.keys.publicKey.export({ format: "jwk" });
    const key = cbor(new Map<number, unknown>([[1, 2], [3, algorithm], [-1, 1], [-2, Buffer.from(jwk.x!, "base64url")], [-3, Buffer.from(jwk.y!, "base64url")]]));
    const attested = Buffer.concat([Buffer.alloc(16), Buffer.from([0, this.id.length]), this.id, key]);
    const object = cbor(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", this.#auth(options.rpId, 0x45, attested)]]));
    return {
      label: "Phone",
      clientDataJSON: this.clientData("webauthn.create", options.challenge, origin).toString("base64url"),
      attestationObject: object.toString("base64url"),
    };
  }

  get(options: any, origin = "https://cinema.test", rp = options.rpId) {
    const clientData = this.clientData("webauthn.get", options.challenge, origin);
    const auth = this.#auth(rp, 0x05);
    return {
      id: this.id.toString("base64url"),
      clientDataJSON: clientData.toString("base64url"),
      authenticatorData: auth.toString("base64url"),
      signature: sign("sha256", Buffer.concat([auth, sha256(clientData)]), this.keys.privateKey).toString("base64url"),
    };
  }
}

export async function register(browser: Browser, device: Authenticator, origin?: string) {
  const options = await browser.post("/api/passkey/register/options");
  return browser.post("/api/passkey/register/verify", device.create(options.body, origin));
}
