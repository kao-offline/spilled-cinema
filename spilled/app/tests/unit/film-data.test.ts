import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Backend } from '../../server/backend.ts';
import { withFilmData } from '../../server/film-data.ts';
import { namesIn } from '../../server/legacy-backend.ts';
import { merge } from '../../server/skips.ts';
import { pick, Tmdb } from '../../server/tmdb.ts';

const IMG = 'https://image.tmdb.org/t/p/';
const LOKI = {
	id: 84958,
	name: 'Loki',
	first_air_date: '2021-06-09',
	vote_count: 10,
	poster_path: '/poster.jpg',
	external_ids: { imdb_id: 'tt9140554' },
	images: {
		backdrops: [{ file_path: '/plain.jpg', iso_639_1: null }, { file_path: '/titled.jpg', iso_639_1: 'en' }],
		logos: [{ file_path: '/logo.png', iso_639_1: 'en' }],
		posters: []
	}
};
const outside = (async (input: RequestInfo | URL) => {
	const url = new URL(String(input));
	const { pathname } = url;
	if (pathname === '/3/search/tv') return Response.json({ results: /loki/i.test(url.searchParams.get('query')!) ? [LOKI] : [] });
	if (pathname === '/3/tv/84958/images') return Response.json(LOKI.images);
	if (pathname === '/3/tv/84958') {
		return Response.json(
			url.searchParams.get('append_to_response')?.startsWith('season')
				? { 'season/1': { episodes: [{ episode_number: 1, name: 'Glorious Purpose', still_path: '/still.jpg' }] } }
				: LOKI
		);
	}
	if (url.hostname === 'api.theintrodb.org') return Response.json({ intro: [{ start_ms: 60_000, end_ms: 90_000 }] });
	return Response.json({}, { status: 404 });
}) as typeof fetch;

const show = (provider: string, slug: string, codes: string[]) => ({
	provider, kind: 'series', slug, title: 'Loki', poster: null, playable: true, alternatives: [],
	seasons: [{ number: 1, episodes: codes.map((code) => ({ code, number: Number(code.slice(-2)), title: null, playable: true })) }]
});
/** Two sources with the same series. The second is an episode ahead. */
function sources(broken = false): Backend & { asked: string[] } {
	const asked: string[] = [];
	const hit = (provider: string, slug: string, years: string | null) => ({ provider, kind: 'series', slug, title: 'Loki', years, poster: null, playable: true });
	return {
		asked,
		async handle(request) {
			const { pathname, search } = new URL(request.url);
			asked.push(pathname + search);
			if (pathname === '/api/search') return Response.json([hit('one', 'loki', '2021 - 2023'), hit('two', 'loki-2021', '2021')]);
			if (pathname === '/api/feeds') {
				const item = (provider: string, slug: string) => ({ provider, kind: 'series', slug, title: 'Loki', image: null });
				return Response.json([
					{ id: 'one:new', title: 'One · New Series', wide: false, items: [item('one', 'loki')] },
					{ id: 'two:new', title: 'Two · Latest Series', wide: false, items: [item('two', 'loki-2021')] }
				]);
			}
			if (pathname === '/api/titles/one/series/loki') return Response.json(show('one', 'loki', ['s01e01']));
			if (pathname === '/api/titles/two/series/loki-2021') return Response.json(show('two', 'loki-2021', ['s01e01', 's01e02']));
			if (pathname.endsWith('/players')) return Response.json({ players: [{ id: 'a' }] });
			if (pathname.endsWith('/play')) {
				if (broken && pathname.includes('/one/')) return Response.json({ error: 'Gone' }, { status: 502 });
				return Response.json({ id: 'a', stream: pathname });
			}
			return Response.json({ error: 'No' }, { status: 404 });
		}
	};
}
const layer = (media: Backend, more = {}) => withFilmData(media, { tmdb: new Tmdb('key', { fetch: outside }), fetch: outside, ...more });
const get = async (backend: Backend, path: string) => {
	const answer = await backend.handle(new Request(`http://web.example${path}`), '');
	return answer!.json();
};

describe('film data', () => {
	it('shows a title once, with its pictures, whatever the number of sources', async () => {
		const backend = layer(sources());
		const hits = await get(backend, '/api/search?q=loki');
		expect(hits).toHaveLength(1);
		expect(hits[0]).toMatchObject({ provider: 'one', tmdbId: 84958, banner: `${IMG}original/titled.jpg`, logo: `${IMG}original/logo.png` });
		const feeds = await get(backend, '/api/feeds');
		expect(feeds).toHaveLength(1);
		expect(feeds[0]).toMatchObject({ title: 'New series', wide: true });
		expect(feeds[0].items).toHaveLength(1);
	});

	it('joins the same names without TMDB too', async () => {
		expect(await get(withFilmData(sources()), '/api/search?q=loki')).toHaveLength(1);
	});

	it('finds a film by a name its source does not know', async () => {
		const film = (id: number, title: string, original: string) => ({ id, media_type: 'movie', title, original_title: original, vote_count: 900 });
		const tmdb = new Tmdb('key', {
			fetch: (async (input: RequestInfo | URL) => {
				const { pathname, searchParams } = new URL(String(input));
				const czech = searchParams.get('language') === 'cs-CZ';
				const results = [film(1, czech ? 'Podfukáři' : 'Now You See Me', 'Now You See Me'), film(2, czech ? 'Podfukáři 2' : 'Now You See Me 2', 'Now You See Me 2')];
				if (pathname === '/3/search/multi') return Response.json({ results });
				if (pathname === '/3/search/movie') return Response.json({ results: czech ? results : [] });
				const one = results.find(({ id }) => pathname === `/3/movie/${id}`);
				return one ? Response.json(one) : Response.json({}, { status: 404 });
			}) as typeof fetch
		});
		const asked: string[] = [];
		const media: Backend = {
			async handle(request) {
				const q = new URL(request.url).searchParams.get('q')!;
				asked.push(q);
				const hit = (slug: string, title: string) => ({ provider: 'one', kind: 'movie', slug, title, years: null, poster: null });
				return Response.json(
					q === 'Podfukáři' ? [hit('p2', 'Podfukáři 2'), hit('p1', 'Podfukáři'), hit('x', 'Podfuk')] : [hit('s', 'Now You Smile')]
				);
			}
		};
		const hits = await get(withFilmData(media, { tmdb }), '/api/search?q=now%20you%20see%20me');
		expect(hits.map((h: { slug: string }) => h.slug)).toEqual(['p1', 'p2', 's']);
		expect(asked).toEqual(['now you see me', 'Podfukáři']);
	});

	it('tells the sources what a film was made in, whatever the page says', async () => {
		const asked: (string | null)[] = [];
		const media: Backend = {
			async handle(request) {
				const { pathname, searchParams } = new URL(request.url);
				if (/\/(play|players)$/.test(pathname)) {
					asked.push(searchParams.get('original'));
					return Response.json({ id: 'a', players: [] });
				}
				if (pathname === '/api/search') return Response.json([]);
				return Response.json({ provider: 'one', kind: 'movie', slug: 'p1', title: 'Conclave', seasons: [{ number: 1, episodes: [{ code: 'movie' }] }] });
			}
		};
		const film = { id: 1, title: 'Conclave', original_language: 'en', vote_count: 900 };
		const tmdb = new Tmdb('key', {
			fetch: (async (input: RequestInfo | URL) => Response.json(/search/.test(String(input)) ? { results: [film] } : film)) as typeof fetch
		});
		await get(withFilmData(media, { tmdb }), '/api/titles/one/movie/p1/movie/players?original=ko');
		await get(withFilmData(media, { tmdb }), '/api/titles/one/movie/p1/movie/play?lang=en');
		expect(asked).toEqual(['en', 'en']);
	});

	it('gives a title its logo, stills and the episodes of every source', async () => {
		const title = await get(layer(sources()), '/api/titles/one/series/loki');
		expect(title.meta).toMatchObject({ logo: `${IMG}original/logo.png`, backdrop: `${IMG}original/plain.jpg` });
		expect(title.seasons[0].episodes).toMatchObject([
			{ code: 's01e01', title: 'Glorious Purpose', still: `${IMG}w300/still.jpg` },
			{ code: 's01e02' }
		]);
	});

	it('plays from another source when the first has no stream or no such episode', async () => {
		expect((await get(layer(sources()), '/api/titles/one/series/loki/s01e01/play')).id).toBe('a');
		expect((await get(layer(sources(true)), '/api/titles/one/series/loki/s01e01/play')).id).toBe('two~loki-2021~a');
		expect((await get(layer(sources()), '/api/titles/one/series/loki/s01e02/play')).id).toBe('two~loki-2021~a');
	});

	it('lists the players of every source and plays the chosen one', async () => {
		const backend = layer(sources());
		const { players } = await get(backend, '/api/titles/one/series/loki/s01e01/players');
		expect(players.map((p: { id: string }) => p.id)).toEqual(['a', 'two~loki-2021~a']);
		const stream = await get(backend, `/api/titles/one/series/loki/s01e01/play?source=${encodeURIComponent(players[1].id)}`);
		expect(stream.stream).toBe('/api/titles/two/series/loki-2021/s01e01/play');
	});

	it('knows where the opening titles are', async () => {
		const { segments } = await get(layer(sources()), '/api/titles/one/series/loki/s01e01/skips');
		expect(segments).toEqual([{ type: 'intro', start: 60, end: 90 }]);
	});

	it('keeps chosen artwork, for people who are signed in and pictures of TMDB', async () => {
		const artworkFile = join(mkdtempSync(join(tmpdir(), 'spilled-')), 'artwork.json');
		const mayChoose = vi.fn(async () => true);
		const backend = layer(sources(), { artworkFile, mayChoose });
		const put = (body: unknown) =>
			backend.handle(
				new Request('http://web.example/api/artwork/one/series/loki', {
					method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
				}), ''
			);
		expect((await get(backend, '/api/artwork/one/series/loki')).banners).toHaveLength(1);
		mayChoose.mockResolvedValueOnce(false);
		expect((await put({ logo: `${IMG}w500/other.png` }))!.status).toBe(401);
		expect((await put({ logo: 'https://evil.example/x.png' }))!.status).toBe(400);
		expect((await put({ logo: `${IMG}original/other.png` }))!.status).toBe(204);
		// Another start, and the page of the other source.
		const again = layer(sources(), { artworkFile });
		expect((await get(again, '/api/titles/two/series/loki-2021')).meta.logo).toBe(`${IMG}original/other.png`);
		await put({ reset: true });
		expect((await get(backend, '/api/titles/one/series/loki')).meta.logo).toBe(`${IMG}original/logo.png`);
	});
});

describe('names and skips', () => {
	it('finds the film people mean', () => {
		const short = { id: 1, title: 'Matrix', release_date: '1998-01-01', vote_count: 2 };
		const film = { id: 2, title: 'The Matrix', release_date: '1999-03-31', vote_count: 20_000 };
		expect(pick('Matrix', [short, film], '1999')).toBe(2);
		expect(pick('Cosmos: A Spacetime Odyssey', [{ id: 3, name: 'Cosmos' }])).toBe(3);
		expect(pick('Nothing like it', [film])).toBeUndefined();
	});
	it('takes the names out of a page title', () => {
		expect(namesIn('East of Eden - Na východ od ráje online seriál | bombuj')).toEqual({ title: 'East of Eden', altTitle: 'Na východ od ráje' });
		expect(namesIn('12 12 12 - 12 12 12 online seriál | bombuj')).toEqual({ title: '12 12 12' });
		expect(namesIn('Loki')).toEqual({ title: 'Loki' });
	});
	it('joins what the databases agree on', () => {
		const near = [
			{ type: 'intro' as const, start: 60, end: 90, weight: 1 },
			{ type: 'intro' as const, start: 62, end: 92, weight: 1 },
			{ type: 'credits' as const, start: 1000, end: null, weight: 1 }
		];
		expect(merge(near)).toEqual([{ type: 'intro', start: 61, end: 91 }, { type: 'credits', start: 1000, end: null }]);
	});
});
