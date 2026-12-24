import { describe, expect, it } from 'vitest';
import { compress, pickEncoding } from '../../server/compress.ts';
import { fold, nextEpisode, placesToWatch } from '../../src/lib/api/format.ts';
import type { Progress, Segment, Session, SourcePlayer, Title } from '../../src/lib/api/types.ts';
import { gate, safeNext } from '../../src/lib/auth/gate.ts';
import { deviceLabel, fromBase64Url, toBase64Url } from '../../src/lib/auth/passkey.ts';
import { artwork } from '../../src/lib/images.ts';
import { legacyHash } from '../../src/lib/legacy.ts';
import { isAppleTouch } from '../../src/lib/player/device.ts';
import { PLAIN_CUES, readCues, writeCues } from '../../src/lib/player/cue-style.ts';
import { writtenIn } from '../../src/lib/languages.ts';
import { fills, objectFit } from '../../src/lib/player/fit.ts';
import { locate } from '../../src/lib/player/screen.ts';
import { skipOffer } from '../../src/lib/player/skips.ts';
import {
	asVtt,
	fetchSubtitles,
	plain,
	subtitleChoices,
	subtitleLanguage
} from '../../src/lib/player/subtitles.ts';
import { nearest, type Box } from '../../src/lib/remote/spatial.ts';
import { nextUp } from '../../src/lib/vault/vault.svelte.ts';

const at = (path: string) => new URL(path, 'https://app.test');

describe('who may see what', () => {
	const session = (change: Partial<Session>) =>
		({ setup: false, account: null, guest: false, mode: 'private', ...change }) as Session;

	it('sends people to the right door', () => {
		expect(gate(session({ setup: true }), at('/'))).toBe('/setup');
		expect(gate(session({ setup: true }), at('/setup'))).toBeUndefined();
		expect(gate(session({}), at('/'))).toBe('/login');
		expect(gate(session({}), at('/search?q=a b'))).toBe('/login?next=%2Fsearch%3Fq%3Da%2520b');
		expect(gate(session({}), at('/login'))).toBeUndefined();
		expect(gate(session({ guest: true, mode: 'public' }), at('/'))).toBeUndefined();
		expect(gate(session({ guest: true }), at('/setup'))).toBe('/');
		expect(gate(undefined, at('/'))).toBeUndefined();
	});

	it('only ever returns to our own pages', () => {
		expect(safeNext('/search?q=x')).toBe('/search?q=x');
		for (const bad of [null, '', 'https://evil.test', '//evil.test', '/\\evil.test', '/login', '/login?next=/']) {
			expect(safeNext(bad)).toBe('/');
		}
	});
});

describe('titles with files missing', () => {
	const show = (...playable: (boolean | undefined)[]) =>
		({
			kind: 'series',
			seasons: [{ number: 1, episodes: playable.map((p, i) => ({ code: `s01e0${i + 1}`, number: i + 1, playable: p })) }]
		}) as Title;
	const seen = (code: string, t: number) => (asked: string) =>
		asked === code ? ({ t, d: 100, at: 1 } as Progress) : undefined;
	const nothing = () => undefined;

	it('offers only what plays', () => {
		expect(nextUp(show(undefined, undefined), nothing)?.code).toBe('s01e01');
		expect(nextUp(show(false, true), nothing)?.code).toBe('s01e02');
		expect(nextUp(show(false, false), nothing)).toBeUndefined();
		expect(nextUp({ kind: 'movie', playable: false } as Title, nothing)).toBeUndefined();
		// Half watched, and the file is gone since.
		expect(nextUp(show(true, false, true), seen('s01e02', 50))).toMatchObject({ code: 's01e03', resume: false });
		expect(nextUp(show(true, true, false), seen('s01e02', 100))?.code).toBe('s01e01');
	});

	it('does not jump over a missing episode by itself', () => {
		expect(nextEpisode(show(true, true), 's01e01')?.episode.code).toBe('s01e02');
		expect(nextEpisode(show(true, false, true), 's01e01')).toBeUndefined();
	});

	it('does not count a source that only knows about titles', () => {
		const tmdb = { id: 'tmdb', label: 'TMDB', playable: false };
		expect(placesToWatch([tmdb, { id: 'library', label: 'Your files', playable: true }])).toHaveLength(1);
		expect(placesToWatch([tmdb])).toEqual([]);
	});
});

it('knows where old addresses went', () => {
	const cases: Record<string, string | undefined> = {
		'#/': '/',
		'#/feed/bombuj': '/source/bombuj',
		'#/title/bombuj/movie/x-1': '/title/bombuj/movie/x-1',
		'#/watch/bombuj/series/x/s01e02?t=5': '/watch/bombuj/series/x/s01e02',
		'#/watch/x/s01e02': '/watch/svetserialu/series/x/s01e02',
		'#/show/x': '/title/svetserialu/series/x',
		'#/tmdb/movie/12': '/tmdb/movie/12',
		'#/file/device%3AMy%20film.mp4': '/device/My%20film.mp4',
		'#/file/abc': '/file/abc',
		'#/settings': '/settings',
		'#main': undefined,
		'': undefined
	};
	for (const [hash, path] of Object.entries(cases)) expect(legacyHash(hash), hash).toBe(path);
});

describe('pictures', () => {
	const url = 'https://image.tmdb.org/t/p/original/a.jpg';
	it('come from TMDB in the sizes that fit', () => {
		expect(artwork(url, 'poster')).toEqual({
			src: 'https://image.tmdb.org/t/p/w342/a.jpg',
			srcset: [185, 342, 500].map((w) => `https://image.tmdb.org/t/p/w${w}/a.jpg ${w}w`).join(', ')
		});
	});
	it('go through the server on any other host', () => {
		expect(artwork('https://cdn.test/a b.jpg?x=1', 'poster')).toEqual({
			src: '/api/image?url=https%3A%2F%2Fcdn.test%2Fa%20b.jpg%3Fx%3D1'
		});
		expect(artwork('https://image.tmdb.org.evil.test/t/p/w500/a.jpg', 'poster')?.src).toMatch(/^\/api\/image/);
		expect(artwork('/icons/a.png', 'logo')).toEqual({ src: '/icons/a.png' });
		expect(artwork(null, 'hero')).toBeUndefined();
	});
});

describe('skip button', () => {
	const segments: Segment[] = [
		{ start: 0, end: 12, type: 'recap' },
		{ start: 14, end: 30, type: 'intro' },
		{ start: 100, end: 110, type: 'outro' },
		{ start: 115, end: null, type: 'credits' }
	];
	it('joins a recap and the intro right after it', () => {
		expect(skipOffer(segments, 3, true)).toEqual({ label: 'Skip recap & intro', to: 30 });
		expect(skipOffer(segments.slice(1), 20, true)).toEqual({ label: 'Skip intro', to: 30 });
		expect(skipOffer(segments, 29.5, true)).toBeUndefined();
	});
	it('offers the next episode over the credits, when there is one', () => {
		expect(skipOffer(segments, 116, true)).toEqual({ label: 'Next episode', to: 'next' });
		expect(skipOffer(segments, 116, false)).toBeUndefined();
		expect(skipOffer(segments, 102, false)).toEqual({ label: 'Skip credits', to: 110 });
	});
});

describe('subtitles', () => {
	it('recognises languages in the labels sources use', () => {
		const labels = { Czech: 'cs', 'CZ/SK': 'cs', České: 'cs', Slovak: 'sk', 'EN forced': 'en', Polski: 'pol' };
		for (const [label, lang] of Object.entries(labels)) expect(subtitleLanguage(label)).toBe(lang);
	});
	it('lists every track once', () => {
		const track = (url: string) => ({ label: 'Czech', url, default: false });
		const player = (hostLabel: string, ...urls: string[]) =>
			({ hostLabel, subtitles: urls.map(track) }) as SourcePlayer;
		const choices = subtitleChoices([player('A', '/1', '/2'), player('B', '/2', '/3')]);
		expect(choices.map((c) => `${c.label} · ${c.note}`)).toEqual(['Czech · A', 'Czech · A', 'Czech · B']);
	});
	it('reads SRT sold as VTT', () => {
		expect(asVtt('\uFEFF1\r\n00:00:01,500 --> 00:00:02,000\r\nHi, you')).toBe(
			'WEBVTT\n\n1\n00:00:01.500 --> 00:00:02.000\nHi, you'
		);
		expect(plain('<i>Tom &amp; Eva</i>{\\an8}')).toBe('Tom & Eva');
	});
	it('tries again when the source is waking up, but not when it says no', async () => {
		const answers = (...statuses: number[]) => {
			const calls: number[] = [];
			const fetch = (async () => {
				const status = statuses[calls.length] ?? 200;
				calls.push(status);
				return new Response('WEBVTT', { status });
			}) as typeof globalThis.fetch;
			return { fetch, calls };
		};
		const { signal } = new AbortController();
		const waking = answers(503, 429, 200);
		await expect(fetchSubtitles('/s', signal, waking.fetch, 1)).resolves.toBe('WEBVTT');
		expect(waking.calls).toHaveLength(3);
		const gone = answers(404);
		await expect(fetchSubtitles('/s', signal, gone.fetch, 1)).rejects.toThrow('404');
		expect(gone.calls).toHaveLength(1);
	});
});

describe('screen', () => {
	it('finds the place under a finger when the picture is turned', () => {
		// A phone held upright, 400 by 800. The top left of the picture is at the top right.
		expect(locate(400, 0, 400, 800, true)).toEqual({ x: 0, y: 0 });
		expect(locate(0, 800, 400, 800, true)).toEqual({ x: 1, y: 1 });
		expect(locate(100, 200, 400, 800, false)).toEqual({ x: 0.25, y: 0.25 });
	});
	it('fills by itself only on a touch screen held sideways', () => {
		expect(fills('auto', true, true)).toBe(true);
		expect(fills('auto', false, true)).toBe(false);
		expect(fills('auto', true, false)).toBe(false);
		expect(fills('fit', true, true)).toBe(false);
		expect(fills('fill', false, false)).toBe(true);
	});
	it('tells an iPad from a Mac', () => {
		const nav = (userAgent: string, platform: string, maxTouchPoints: number) => ({
			userAgent,
			platform,
			maxTouchPoints
		});
		expect(isAppleTouch(nav('Macintosh', 'MacIntel', 5))).toBe(true);
		expect(isAppleTouch(nav('Macintosh', 'MacIntel', 0))).toBe(false);
		expect(isAppleTouch(nav('iPhone', 'iPhone', 5))).toBe(true);
	});
});

it('moves like a TV remote', () => {
	const box = (left: number, top: number): Box => ({ left, top, right: left + 100, bottom: top + 100 });
	const grid = [box(110, 0), box(220, 0), box(0, 110), box(110, 110)];
	expect(nearest(box(0, 0), grid, 'right')).toBe(0);
	expect(nearest(box(0, 0), grid, 'down')).toBe(2);
	expect(nearest(box(110, 0), grid.slice(1), 'down')).toBe(2);
	expect(nearest(box(0, 0), grid, 'up')).toBe(-1);
});

describe('compression', () => {
	const ask = (accept: string) => new Request('http://x/', { headers: { 'accept-encoding': accept } });
	const page = (headers: HeadersInit = { 'content-type': 'text/html' }) =>
		new Response('word '.repeat(1000), { headers });

	it('picks the best the browser takes', () => {
		expect(pickEncoding('gzip, deflate, br')).toBe('br');
		expect(pickEncoding('gzip;q=0.5, br;q=0')).toBe('gzip');
		expect(pickEncoding('identity')).toBeUndefined();
	});
	it('packs pages and leaves streams and packed answers alone', async () => {
		const packed = await compress(ask('br'), page());
		expect(packed.headers.get('content-encoding')).toBe('br');
		expect(Number(packed.headers.get('content-length'))).toBeLessThan(200);
		for (const type of ['text/event-stream', 'video/mp4', 'application/vnd.apple.mpegurl']) {
			const answer = page({ 'content-type': type });
			expect(await compress(ask('br'), answer)).toBe(answer);
		}
		const done = page({ 'content-type': 'text/html', 'content-encoding': 'gzip' });
		expect(await compress(ask('br'), done)).toBe(done);
	});
});

it('carries bytes to and from the passkey format', () => {
	const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
	const text = toBase64Url(bytes.buffer);
	expect(text).not.toMatch(/[+/=]/);
	expect(fromBase64Url(text)).toEqual(bytes);
	expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('iPhone');
});

it('folds accents for searching', () => {
	expect(fold(' Perníkový Táta')).toBe('pernikovy tata');
});

describe('what someone chose for the picture and the subtitles', () => {
	it('fits the picture as asked', () => {
		expect(objectFit('stretch', false, true)).toBe('fill');
		expect(objectFit('zoom', true, true)).toBe('contain');
		expect(objectFit('auto', true, true)).toBe('cover');
	});
	it('keeps only what differs from the usual look, and forgets what it does not know', () => {
		const style = { ...PLAIN_CUES, size: 'large', color: 'yellow' } as const;
		expect(writeCues(PLAIN_CUES)).toBeNull();
		expect(readCues(writeCues(style))).toEqual(style);
		expect(readCues('size:enormous nonsense edge:outline')).toEqual({ ...PLAIN_CUES, edge: 'outline' });
	});
	it('reads the language of a subtitle file from its words', () => {
		expect(writtenIn('Nevěřím, že přišel. Můžeš mi říct, kdy tě uvidím? Běž!'.repeat(3))).toBe('cs');
		expect(writtenIn('Ako sa máš? Nie som doma, čo keď sme stŕpli. Kôň, päť.'.repeat(4))).toBe('sk');
		expect(writtenIn('What is this? You and the others.'.repeat(4))).toBe('en');
		expect(writtenIn('1 2 3')).toBeUndefined();
	});
});
