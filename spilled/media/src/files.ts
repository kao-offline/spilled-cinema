/** Sends a video file, whole or in part, without holding it in memory. */
import { constants, promises as fs } from "node:fs";
import { basename, extname } from "node:path";
import { HttpError } from "./http.ts";

const TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
};
const CHUNK = 256 * 1024;
const MAX_CAPTIONS = 4 * 1024 * 1024;

export type Range = { start: number; end: number };

/**
 * The asked part of a file; null for the whole file, "invalid" when it lies
 * outside. Several ranges at once are answered with the whole file.
 */
export function parseRange(header: string | null, size: number): Range | null | "invalid" {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (!match || (!match[1] && !match[2])) return null;
  if (!match[1]) {
    const last = Math.min(Number(match[2]), size);
    return last ? { start: size - last, end: size - 1 } : "invalid";
  }
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (match[2] && Number(match[2]) < start) return null;
  return start < size ? { start, end } : "invalid";
}

export async function sendVideo(path: string, request: Request): Promise<Response> {
  const stat = await fs.stat(path).catch(() => null);
  if (!stat?.isFile()) throw new HttpError(404, "That file is gone.");
  const { size } = stat;
  const modified = new Date(Math.floor(stat.mtimeMs / 1000) * 1000);
  const etag = `"${size.toString(36)}-${Math.round(stat.mtimeMs).toString(36)}"`;
  const headers = new Headers({
    "accept-ranges": "bytes",
    // The browser may keep parts, but asks here (and so past the guard) each time.
    "cache-control": "private, no-cache",
    "content-type": TYPES[extname(path).toLowerCase()] ?? "application/octet-stream",
    etag,
    "last-modified": modified.toUTCString(),
    "x-content-type-options": "nosniff",
  });
  if (new URL(request.url).searchParams.has("download")) {
    const name = encodeURIComponent(basename(path)).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    headers.set("content-disposition", `attachment; filename*=UTF-8''${name}`);
  }
  const none = request.headers.get("if-none-match");
  const since = Date.parse(request.headers.get("if-modified-since") ?? "");
  if (none ? none === "*" || none.split(",").some((t) => t.trim().replace(/^W\//, "") === etag) : since >= modified.getTime()) {
    return new Response(null, { status: 304, headers });
  }
  // A part of an older version of the file would not fit the rest.
  const only = request.headers.get("if-range");
  const current = !only || only === etag || Date.parse(only) === modified.getTime();
  const range = current ? parseRange(request.headers.get("range"), size) : null;
  if (range === "invalid") {
    headers.set("content-range", `bytes */${size}`);
    headers.delete("content-type");
    return new Response(null, { status: 416, headers });
  }
  const { start, end } = range ?? { start: 0, end: size - 1 };
  headers.set("content-length", String(end - start + 1));
  if (range) headers.set("content-range", `bytes ${start}-${end}/${size}`);
  const body = request.method === "HEAD" || size === 0 ? null : read(path, start, end);
  return new Response(body, { status: range ? 206 : 200, headers });
}

/** Opens the file only when somebody reads, and closes it when they stop. */
function read(path: string, start: number, end: number): ReadableStream<Uint8Array> {
  let file: fs.FileHandle | undefined;
  let at = start;
  const close = async () => {
    const open = file;
    file = undefined;
    await open?.close();
  };
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          file ??= await fs.open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
          const wanted = Math.min(CHUNK, end - at + 1);
          const { bytesRead, buffer } = await file.read(Buffer.allocUnsafeSlow(wanted), 0, wanted, at);
          // The promised length can no longer be kept, so break off instead of ending well.
          if (!bytesRead) throw new Error(`${path} became shorter while it was being read.`);
          at += bytesRead;
          controller.enqueue(bytesRead === wanted ? buffer : buffer.subarray(0, bytesRead));
          if (at > end) {
            await close();
            controller.close();
          }
        } catch (error) {
          await close();
          throw error;
        }
      },
      cancel: close,
    },
    { highWaterMark: 0 },
  );
}

const TIME = /^\s*(?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3}\s+-->\s+/m;

/** SRT or WebVTT to WebVTT; null when there is not one line of text in it. */
export function toWebVtt(body: string): string | null {
  const text = body.replace(/^\ufeff/, "").trimStart();
  if (!TIME.test(text)) return null;
  if (/^webvtt/i.test(text)) return text;
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  return `WEBVTT\n\n${lines.map((l) => (l.includes("-->") ? l.replace(/(\d{1,2}:\d{2}),(\d{1,3})/g, "$1.$2") : l)).join("\n")}`;
}

export async function sendCaptions(path: string): Promise<Response> {
  const stat = await fs.stat(path).catch(() => null);
  if (!stat?.isFile()) throw new HttpError(404, "Those subtitles are gone.");
  if (stat.size > MAX_CAPTIONS) throw new HttpError(422, "Those subtitles are too large.");
  const bytes = await fs.readFile(path);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Older Czech and Slovak subtitles.
    text = new TextDecoder("windows-1250").decode(bytes);
  }
  const vtt = toWebVtt(text);
  if (vtt === null) throw new HttpError(422, "Those subtitles cannot be read.");
  return new Response(vtt, {
    headers: { "content-type": "text/vtt; charset=utf-8", "cache-control": "private, no-store" },
  });
}
