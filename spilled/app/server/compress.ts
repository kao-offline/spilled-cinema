import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const brotli = promisify(brotliCompress);
const zip = promisify(gzip);

const TEXT = /^(?:text\/(?:html|css|plain|vtt)|application\/(?:json|javascript|manifest\+json)|image\/svg\+xml)/;
/** Smaller answers fit in one packet anyway. */
const MIN = 1024;
/** Larger ones would hold up the first byte. */
const MAX = 4 * 1024 * 1024;

export function pickEncoding(accept: string | null): 'br' | 'gzip' | undefined {
	if (!accept) return undefined;
	const accepted = accept.split(',').filter((part) => !/;\s*q=0(?:\.0*)?\s*$/.test(part));
	const has = (name: string) => accepted.some((part) => part.trim().split(';')[0] === name);
	return has('br') ? 'br' : has('gzip') ? 'gzip' : undefined;
}

/** Packs pages and JSON. Streams, pictures and event feeds pass through untouched. */
export async function compress(request: Request, response: Response): Promise<Response> {
	const { headers } = response;
	if (
		!response.body ||
		request.method === 'HEAD' ||
		response.status === 206 ||
		headers.has('content-encoding') ||
		!TEXT.test(headers.get('content-type') ?? '') ||
		/no-transform/.test(headers.get('cache-control') ?? '') ||
		Number(headers.get('content-length') ?? 0) > MAX
	) {
		return response;
	}
	const next = new Headers(headers);
	next.append('vary', 'accept-encoding');
	const encoding = pickEncoding(request.headers.get('accept-encoding'));
	if (!encoding) return new Response(response.body, { status: response.status, headers: next });

	const plain = new Uint8Array(await response.arrayBuffer());
	if (plain.byteLength < MIN || plain.byteLength > MAX) {
		return new Response(plain, { status: response.status, headers: next });
	}
	const packed =
		encoding === 'br'
			? await brotli(plain, {
					params: {
						[constants.BROTLI_PARAM_QUALITY]: 5,
						[constants.BROTLI_PARAM_SIZE_HINT]: plain.byteLength
					}
				})
			: await zip(plain, { level: 6 });
	next.set('content-encoding', encoding);
	next.set('content-length', String(packed.byteLength));
	// The packed copy is another file as far as a cache can tell.
	const etag = next.get('etag');
	if (etag && !etag.startsWith('W/')) next.set('etag', `W/${etag}`);
	return new Response(new Uint8Array(packed), { status: response.status, headers: next });
}
