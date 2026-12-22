/** Just enough CBOR to read a passkey's attestation and public key. */
export type Cbor = number | string | Buffer | Cbor[] | Map<number | string, Cbor> | null;

const MAX_DEPTH = 8;

/** Reads one value at `offset`; throws a RangeError on anything malformed. */
export function readCbor(data: Buffer, offset = 0, depth = 0): { value: Cbor; end: number } {
  if (depth > MAX_DEPTH) throw new RangeError("Nested too deeply.");
  const first = data.readUInt8(offset);
  let at = offset + 1;
  const major = first >> 5;
  const info = first & 0x1f;
  let arg = info;
  if (info === 24) {
    arg = data.readUInt8(at);
    at += 1;
  } else if (info === 25) {
    arg = data.readUInt16BE(at);
    at += 2;
  } else if (info === 26) {
    arg = data.readUInt32BE(at);
    at += 4;
  } else if (info === 27) {
    arg = Number(data.readBigUInt64BE(at));
    at += 8;
  } else if (info > 27) {
    throw new RangeError("Unsupported length.");
  }
  switch (major) {
    case 0:
      return { value: arg, end: at };
    case 1:
      return { value: -1 - arg, end: at };
    case 2:
    case 3: {
      const end = at + arg;
      if (end > data.length) throw new RangeError("Cut short.");
      const bytes = data.subarray(at, end);
      return { value: major === 2 ? bytes : bytes.toString("utf8"), end };
    }
    case 4: {
      const items: Cbor[] = [];
      for (let i = 0; i < arg; i++) {
        const item = readCbor(data, at, depth + 1);
        items.push(item.value);
        at = item.end;
      }
      return { value: items, end: at };
    }
    case 5: {
      const map = new Map<number | string, Cbor>();
      for (let i = 0; i < arg; i++) {
        const key = readCbor(data, at, depth + 1);
        const item = readCbor(data, key.end, depth + 1);
        if (typeof key.value === "number" || typeof key.value === "string") map.set(key.value, item.value);
        at = item.end;
      }
      return { value: map, end: at };
    }
    case 7:
      return { value: null, end: at };
    default:
      throw new RangeError("Unsupported type.");
  }
}
