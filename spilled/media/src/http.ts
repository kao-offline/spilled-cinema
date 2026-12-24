/** Small helpers around web-standard requests and responses. */

/** Thrown by handlers; becomes a `{ "error": … }` answer. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly retryAfter: number | undefined;
  constructor(status: number, message: string, code?: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

/** Nothing on this server can answer. The web app shows an empty state for this code. */
export const notAvailable = (message: string) => new HttpError(404, message, "not_available");

export function json(value: unknown, { status = 200, maxAge }: { status?: number; maxAge?: number } = {}): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "content-type": "application/json",
      // Answers depend on who is asking, so only their own browser may keep them.
      "cache-control": maxAge === undefined ? "no-store" : `private, max-age=${maxAge}`,
    },
  });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) {
    const response = json({ error: error.message, ...(error.code && { code: error.code }) }, { status: error.status });
    if (error.retryAfter !== undefined) response.headers.set("retry-after", String(error.retryAfter));
    return response;
  }
  console.error(error);
  return json({ error: "Something went wrong on the server." }, { status: 500 });
}

/** A small JSON object from the request's body. */
export async function readJson(request: Request, limit = 16 * 1024): Promise<Record<string, unknown>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (request.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > limit) throw new HttpError(413, "That is too much data.");
    chunks.push(chunk);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Expected JSON.");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new HttpError(400, "Expected a JSON object.");
  return value as Record<string, unknown>;
}
