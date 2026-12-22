import { readFile } from 'node:fs/promises';

const cache = new Map<string, Promise<Buffer>>();

function file(name: string): Promise<Buffer> {
	let data = cache.get(name);
	if (!data) {
		data = readFile(new URL(`./media/${name}`, import.meta.url));
		cache.set(name, data);
	}
	return data;
}

/** What a typical picture of that size weighs on TMDB, in kilobytes. */
const WEIGHT: Record<string, number> = {
	'poster-185': 12,
	'poster-342': 30,
	'poster-500': 55,
	'poster-780': 110,
	'wide-300': 12,
	'wide-780': 60,
	'wide-1280': 130
};

export const ART_PATH = /\/t\/p\/(w\d+|original)\/(poster|wide)/;

/** A picture in the closest size there is, padded so it takes as long to load as a real one. */
export async function image(kind: string, size: string): Promise<Response> {
	const wanted = Number(size.slice(1)) || 1280;
	const sizes = kind === 'wide' ? [300, 780, 1280] : [185, 342, 500, 780];
	const name = `${kind}-${sizes.find((w) => w >= wanted) ?? sizes.at(-1)!}`;
	const picture = await file(`${name}.jpg`);
	// Bytes after the end of a JPEG are ignored.
	const body = new Uint8Array(Math.max(picture.length, (WEIGHT[name] ?? 0) * 1024));
	body.set(picture);
	return new Response(body, {
		headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000' }
	});
}

const SEGMENTS = 30;
const SEGMENT_SECONDS = 4;

/** Two minutes of video: one segment, over and over. */
export function playlist(track: string, host: string): Response {
	const lines = Array.from({ length: SEGMENTS }, (_, n) =>
		[
			...(n ? ['#EXT-X-DISCONTINUITY'] : []),
			`#EXTINF:${SEGMENT_SECONDS}.0,`,
			`/api/stream/segment.ts?fixture=${track}&host=${host}&n=${n}`
		].join('\n')
	);
	const body = [
		'#EXTM3U',
		'#EXT-X-VERSION:3',
		`#EXT-X-TARGETDURATION:${SEGMENT_SECONDS}`,
		'#EXT-X-PLAYLIST-TYPE:VOD',
		...lines,
		'#EXT-X-ENDLIST',
		''
	].join('\n');
	return new Response(body, { headers: { 'content-type': 'application/vnd.apple.mpegurl' } });
}

export async function segment(track: string): Promise<Response> {
	const body = new Uint8Array(await file(`${track}.m2ts`));
	return new Response(body, { headers: { 'content-type': 'video/mp2t' } });
}

/** One line every four seconds. */
export function captions(name: string): Response {
	const two = (n: number) => String(n).padStart(2, '0');
	const time = (s: number) => `00:${two(Math.floor(s / 60))}:${two(s % 60)}.000`;
	const cues = Array.from(
		{ length: SEGMENTS },
		(_, i) => `${time(i * 4)} --> ${time(i * 4 + 4)}\n${name} line ${i + 1}\n`
	);
	return new Response(`WEBVTT\n\n${cues.join('\n')}`, { headers: { 'content-type': 'text/vtt' } });
}

/** A finished download, whole or in part. */
export async function download(request: Request): Promise<Response> {
	const body = await file('file.mp4');
	const etag = '"fixture-file"';
	const headers = { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', etag };
	const range = request.headers.get('range')?.match(/^bytes=(\d+)-(\d*)$/);
	if (!range || (request.headers.get('if-range') ?? etag) !== etag) {
		return new Response(new Uint8Array(body), {
			headers: { ...headers, 'content-length': String(body.length) }
		});
	}
	const from = Number(range[1]);
	const to = Math.min(range[2] ? Number(range[2]) : Infinity, body.length - 1);
	if (from > to) return new Response(null, { status: 416 });
	const part = new Uint8Array(body.subarray(from, to + 1));
	return new Response(part, {
		status: 206,
		headers: {
			...headers,
			'content-length': String(part.length),
			'content-range': `bytes ${from}-${to}/${body.length}`
		}
	});
}
