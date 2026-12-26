import { describe, expect, it, vi } from 'vitest';
import { legacyBackend } from '../../server/legacy-backend.ts';

function fakeLegacyServer() {
	const calls: { path: string; method: string; body?: unknown }[] = [];
	const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(String(input));
		const method = init?.method ?? 'GET';
		const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
		calls.push({ path: url.pathname, method, body });

		if (url.pathname === '/api/status') return Response.json({ nodeName: 'Living room' });
		if (url.pathname === '/api/provider-modules') {
			return Response.json({
				modules: [{
					moduleId: 'svetserialu',
					displayName: 'SvetSerialu',
					status: 'active',
					capabilities: {
						import: true,
						player: true,
						search: true,
						feeds: [{ feedId: 'new-episodes', title: 'New episodes', itemGranularity: 'episode' }]
					}
				}]
			});
		}
		if (url.pathname === '/api/provider-search') {
			return Response.json({
				results: [
					{
						title: 'Playable show',
						slug: 'playable-show',
						importSlug: 'playable-show',
						provider: 'svetserialu',
						mediaType: 'serial',
						availableNow: true
					},
					{
						title: 'Unavailable show',
						slug: 'unavailable-show',
						provider: 'svetserialu',
						mediaType: 'serial',
						availableNow: false
					}
				]
			});
		}
		if (url.pathname === '/api/provider-feed') {
			return Response.json({
				continueCursor: '1',
				items: [{
					title: 'New playable episode',
					slug: 'playable-show',
					importSlug: 'playable-show',
					provider: 'svetserialu',
					mediaType: 'serial',
					availableNow: true,
					episode: { episodeCode: 's01e02', episodeTitle: 'Second episode' }
				}]
			});
		}
		if (url.pathname === '/api/provider-import') {
			return Response.json({
				show: {
					slug: 'playable-show',
					title: 'Playable show',
					mediaType: 'serial',
					availableSeasons: [1],
					episodes: [{
						id: 'episode-1',
						seasonNumber: 1,
						episodeNumber: 1,
						episodeCode: 's01e01',
						episodeTitle: 'Pilot',
						players: [{
							alias: 'svet-1',
							provider: 'svetserialu',
							label: 'SvetSerialu',
							language: 'Czech',
							embedUrl: 'https://player.example/embed/1',
							sourcePageUrl: 'https://svetserialu.to/serial/playable-show'
						}],
						selectedPlayerAlias: 'svet-1'
					}]
				}
			});
		}
		if (url.pathname === '/api/player/playback-resolve') {
			return Response.json({
				playbackUrl: '/api/download-full/browser-file?url=source',
				streamType: 'hls'
			});
		}
		return Response.json({ error: `Unexpected route ${url.pathname}` }, { status: 404 });
	}) as typeof globalThis.fetch;
	return { calls, fetcher };
}

describe('legacy backend compatibility', () => {
	it.each([
		{ genres: ['Anime', 'Action'], expected: true },
		{ genres: ['Animation'], expected: false },
		{ genres: [], expected: undefined },
		{ genres: ['Anime'], anime: false, expected: false }
	])('preserves anime classification without treating every animation as anime: %j', async ({ expected, ...metadata }) => {
		const { fetcher } = fakeLegacyServer();
		const backend = legacyBackend('http://127.0.0.1:8787', async (input, init) => {
			const response = await fetcher(input, init);
			if (new URL(String(input)).pathname !== '/api/provider-feed') return response;
			const data = await response.json();
			Object.assign(data.items[0], metadata, { audioBuckets: ['all', 'dubbing'] });
			return Response.json(data);
		});
		const response = await backend.handle(new Request('http://rewrite.local/api/feeds/svetserialu/new-episodes'), '127.0.0.1');
		const { items } = await response!.json();
		expect(items[0].anime).toBe(expected);
		expect(items[0].audio).toEqual(['dubbing']);
	});
	it('deduplicates repeated episodes in Home and paged feeds', async () => {
		const { fetcher } = fakeLegacyServer();
		const backend = legacyBackend('http://127.0.0.1:8787', async (input, init) => {
			const response = await fetcher(input, init);
			if (new URL(String(input)).pathname !== '/api/provider-feed') return response;
			const data = await response.json();
			data.items.push({ ...data.items[0] });
			return Response.json(data);
		});
		const home = await backend.handle(new Request('http://rewrite.local/api/feeds'), '127.0.0.1');
		expect((await home?.json())[0].items).toHaveLength(1);
		const page = await backend.handle(new Request('http://rewrite.local/api/feeds/svetserialu/new-episodes'), '127.0.0.1');
		expect((await page?.json()).items).toHaveLength(1);
	});

	it('forwards provider images through the existing byte proxy', async () => {
		const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(new Uint8Array([1, 2, 3]), {
			headers: { 'content-type': 'image/jpeg', 'content-length': '3', 'content-disposition': 'attachment' }
		}));
		const backend = legacyBackend('http://127.0.0.1:8787', fetcher);
		const response = await backend.handle(new Request('http://rewrite.local/api/image?url=https%3A%2F%2Fimages.example%2Fposter.jpg'), '127.0.0.1');
		expect(String(fetcher.mock.calls[0]?.[0])).toBe('http://127.0.0.1:8787/api/download-full/browser-file?url=https%3A%2F%2Fimages.example%2Fposter.jpg');
		expect(response?.headers.get('content-type')).toBe('image/jpeg');
		expect(response?.headers.get('content-disposition')).toBeNull();
		expect(response?.headers.get('x-content-type-options')).toBe('nosniff');
		expect([...new Uint8Array(await response!.arrayBuffer())]).toEqual([1, 2, 3]);
	});

	it('rejects HTML returned for a provider image', async () => {
		const backend = legacyBackend('http://127.0.0.1:8787', async () => new Response('<script>bad()</script>', { headers: { 'content-type': 'text/html' } }));
		const response = await backend.handle(new Request('http://rewrite.local/api/image?url=https%3A%2F%2Fimages.example%2Fposter.jpg'), '127.0.0.1');
		expect(response?.status).toBe(502);
	});

	it('keeps working Home feeds when another upstream feed fails', async () => {
		const { fetcher } = fakeLegacyServer();
		const backend = legacyBackend('http://127.0.0.1:8787', async (input, init) => {
			const path = new URL(String(input)).pathname;
			if (path === '/api/provider-modules') {
				const response = await fetcher(input, init);
				const data = await response.json();
				data.modules[0].capabilities.feeds.push({ feedId: 'broken', title: 'Broken' });
				return Response.json(data);
			}
			if (path === '/api/provider-feed' && JSON.parse(String(init?.body)).feedId === 'broken') {
				return Response.json({ error: 'Upstream unavailable' }, { status: 500 });
			}
			return fetcher(input, init);
		});
		const response = await backend.handle(new Request('http://rewrite.local/api/feeds'), '127.0.0.1');
		expect(response?.status).toBe(200);
		expect(await response?.json()).toMatchObject([{
			id: 'svetserialu:new-episodes', items: [{ title: 'New playable episode' }]
		}]);
	});

	it('still reports an error when every upstream feed fails', async () => {
		const { fetcher } = fakeLegacyServer();
		const backend = legacyBackend('http://127.0.0.1:8787', async (input, init) => {
			if (new URL(String(input)).pathname === '/api/provider-feed') {
				return Response.json({ error: 'Upstream unavailable' }, { status: 503 });
			}
			return fetcher(input, init);
		});
		const response = await backend.handle(new Request('http://rewrite.local/api/feeds'), '127.0.0.1');
		expect(response?.status).toBe(502);
		expect(await response?.json()).toMatchObject({ error: expect.stringContaining('failed (503)') });
	});

	it('keeps only playable search results and resolves a source through the legacy player', async () => {
		const { calls, fetcher } = fakeLegacyServer();
		const backend = legacyBackend('http://127.0.0.1:8787', fetcher);

		const providers = await backend.handle(new Request('http://rewrite.local/api/providers'), '127.0.0.1');
		expect(await providers?.json()).toEqual([{
			id: 'svetserialu',
			label: 'SvetSerialu',
			feeds: [{ id: 'new-episodes', title: 'New episodes' }]
		}]);

		const feed = await backend.handle(
			new Request('http://rewrite.local/api/feeds/svetserialu/new-episodes?page=2'),
			'127.0.0.1'
		);
		expect(await feed?.json()).toEqual({
			items: [{
				provider: 'svetserialu',
				kind: 'series',
				slug: 'playable-show',
				title: 'New playable episode',
				image: null,
				code: 's01e02',
				note: 'Second episode',
				audio: []
			}],
			next: 2
		});
		expect(calls.find((call) => call.path === '/api/provider-feed')?.body).toMatchObject({
			moduleId: 'svetserialu',
			cursor: '1'
		});

		const search = await backend.handle(new Request('http://rewrite.local/api/search?q=show'), '127.0.0.1');
		expect(calls.some((call) => call.path === '/api/search')).toBe(false);
		expect(calls.find((call) => call.path === '/api/provider-search')?.body).toMatchObject({
			moduleId: 'svetserialu', query: 'show'
		});
		expect(await search?.json()).toEqual([{
			provider: 'svetserialu',
			kind: 'series',
			slug: 'playable-show',
			title: 'Playable show',
			years: null,
			poster: null,
			playable: true
		}]);

		const title = await backend.handle(
			new Request('http://rewrite.local/api/titles/svetserialu/series/playable-show'),
			'127.0.0.1'
		);
		expect(await title?.json()).toMatchObject({
			provider: 'svetserialu',
			providerLabel: 'SvetSerialu',
			kind: 'series',
			seasons: [{ episodes: [{ code: 's01e01', playable: true }] }]
		});

		const languages = await backend.handle(
			new Request('http://rewrite.local/api/titles/svetserialu/series/playable-show/languages?season=1'),
			'127.0.0.1'
		);
		expect(await languages?.json()).toEqual({
			episodes: { 's01e01': [{ id: 'czech', label: 'Czech' }] }
		});

		const allLanguages = await backend.handle(
			new Request('http://rewrite.local/api/titles/svetserialu/series/playable-show/languages'),
			'127.0.0.1'
		);
		expect(await allLanguages?.json()).toEqual({
			episodes: { 's01e01': [{ id: 'czech', label: 'Czech' }] }
		});

		const play = await backend.handle(
			new Request('http://rewrite.local/api/titles/svetserialu/series/playable-show/s01e01/play?lang=czech'),
			'127.0.0.1'
		);
		expect(await play?.json()).toMatchObject({
			stream: '/api/download-full/browser-file?url=source',
			kind: 'hls',
			language: { id: 'czech', label: 'Czech' }
		});
		expect(calls.find((call) => call.path === '/api/player/playback-resolve')?.body).toMatchObject({
			episodeId: 'episode-1',
			activePlayerAlias: 'svet-1'
		});
	});

	it('reports unsupported legacy operations rather than returning fake success data', async () => {
		const backend = legacyBackend('http://127.0.0.1:8787', fakeLegacyServer().fetcher);
		const response = await backend.handle(
			new Request('http://rewrite.local/api/admin/accounts'),
			'127.0.0.1'
		);
		expect(response?.status).toBe(501);
		expect(await response?.json()).toMatchObject({ code: 'not_available' });
	});
});

describe('finding a stream that works', () => {
	const player = (alias: string, host: string, language: string) => ({
		alias, provider: host, label: alias, language, embedUrl: `https://${host}.example/e/1`
	});
	const show = {
		slug: 'show', title: 'Show', mediaType: 'serial',
		episodes: [{
			id: 'e1', seasonNumber: 1, episodeNumber: 1, episodeCode: 's01e01', episodeTitle: null, selectedPlayerAlias: 'a',
			players: [player('a', 'alpha', 'CZ dabing'), player('b', 'beta', 'CZ dabing'), player('c', 'gamma', 'English audio + CZ/SK subtitles')]
		}]
	};
	const setup = (dead: string[] = []) =>
		legacyBackend('http://legacy.local', (async (input: RequestInfo | URL, init?: RequestInit) => {
			const path = new URL(String(input)).pathname;
			if (path === '/api/provider-import') return Response.json({ show });
			// Like the real one: the asked source, or else any other it was given.
			const { players } = JSON.parse(String(init?.body)) as { players: { alias: string }[] };
			const alive = players.find(({ alias }) => !dead.includes(alias));
			if (!alive) return Response.json({ error: 'Gone.' }, { status: 502 });
			return Response.json({ playerAlias: alive.alias, playbackUrl: `/media/${alive.alias}`, streamType: 'hls' });
		}) as typeof fetch);
	const play = async (query: string, dead?: string[]) => {
		const response = await setup(dead).handle(new Request(`http://web.local/api/titles/svetserialu/series/show/s01e01/play${query}`), '');
		return { status: response!.status, ...((await response!.json()) as { id?: string; host?: string }) };
	};

	it('skips a source by the host it was told', async () => {
		const first = await play('');
		expect(first).toMatchObject({ id: 'a', host: 'alpha.example' });
		expect(await play(`?skip=${first.host}`)).toMatchObject({ id: 'b' });
	});
	it('goes on to the next one when a source gives no stream', async () => {
		expect(await play('', ['a'])).toMatchObject({ status: 200, id: 'b' });
		expect(await play('', ['a', 'b', 'c'])).toMatchObject({ status: 502 });
	});
	it('says which source really plays, and never swaps the one or the language someone asked for', async () => {
		expect(await play('?lang=cz-dabing', ['a'])).toMatchObject({ id: 'b', host: 'beta.example' });
		expect(await play('?lang=en', ['c'])).toMatchObject({ status: 502 });
		expect(await play('?source=a', ['a'])).toMatchObject({ status: 502 });
	});
	it('understands a language in other words than the source uses', async () => {
		expect(await play('?lang=en')).toMatchObject({ id: 'c' });
		expect(await play('?lang=czech-audio')).toMatchObject({ id: 'a' });
		expect(await play('?lang=sk')).toMatchObject({ status: 422 });
	});
});

describe('a long series', () => {
	const players = [{ alias: 'a', provider: 'alpha', label: 'a', language: 'CZ dabing', embedUrl: 'https://alpha.example/e/1' }];
	const setup = () => {
		const scopes: unknown[] = [];
		const backend = legacyBackend('http://legacy.local', (async (input: RequestInfo | URL, init?: RequestInit) => {
			const path = new URL(String(input)).pathname;
			if (path === '/api/provider-modules') return Response.json({ modules: [] });
			if (path !== '/api/provider-import') return Response.json({ playbackUrl: '/media/a', streamType: 'hls' });
			const { scope } = JSON.parse(String(init?.body));
			scopes.push(scope);
			const episodes = [1, 2].map((n) => {
				const episodeCode = `s01e0${n}`;
				const wanted = scope?.players !== false && (!scope?.episodeCode || scope.episodeCode === episodeCode);
				return { id: `e${n}`, seasonNumber: 1, episodeNumber: n, episodeCode, players: wanted ? players : [] };
			});
			return Response.json({ show: { slug: 'long', title: 'Long', mediaType: 'serial', playersPending: Boolean(scope), episodes } });
		}) as typeof fetch);
		const get = async (path: string) =>
			(await backend.handle(new Request(`http://web.local/api/titles/svetserialu/series/long${path}`), ''))!.json();
		return { scopes, get };
	};

	it('is listed without looking up any players, and can still be watched', async () => {
		const { scopes, get } = setup();
		const title = await get('');
		expect(title.playable).toBe(true);
		expect(title.seasons[0].episodes.map((episode: { playable: boolean }) => episode.playable)).toEqual([true, true]);
		await get('');
		expect(scopes).toEqual([{ players: false }]);
	});
	it('looks up the players of the one episode that is opened', async () => {
		const { scopes, get } = setup();
		expect((await get('/s01e02/players')).players).toHaveLength(1);
		expect(await get('/s01e02/play')).toMatchObject({ id: 'a' });
		expect(scopes).toEqual([{ players: false }, { seasonNumber: 1, episodeCode: 's01e02' }]);
	});
	it('knows the languages of one season', async () => {
		const { scopes, get } = setup();
		expect(Object.keys((await get('/languages?season=1')).episodes)).toEqual(['s01e01', 's01e02']);
		expect(scopes).toEqual([{ seasonNumber: 1 }]);
	});
});

describe('names that saved titles go by', () => {
	const backend = () =>
		legacyBackend('http://legacy.local', (async (input: RequestInfo | URL, init?: RequestInit) => {
			if (new URL(String(input)).pathname === '/api/provider-modules') return Response.json({ modules: [] });
			// The legacy server puts its own name in front, and writes short episode codes.
			const { slug } = JSON.parse(String(init?.body));
			expect(slug).toBe('silo');
			const players = [{ alias: 'a', provider: 'alpha', label: 'a', embedUrl: 'https://alpha.example/e/1' }];
			return Response.json({ show: { slug: 'bombuj-silo', title: 'Silo', mediaType: 'serial', episodes: [
				{ id: 'e1', seasonNumber: 1, episodeNumber: 2, episodeCode: 's1e2', players }
			] } });
		}) as typeof fetch);
	const get = async (path: string) => (await backend().handle(new Request(`http://web.local/api/titles/bombuj/series/${path}`), ''))!;

	it('are the same as in the libraries people already have', async () => {
		for (const slug of ['silo', 'bombuj-silo']) {
			const title = await (await get(slug)).json();
			expect(title.slug).toBe('silo');
			expect(title.seasons[0].episodes[0].code).toBe('s01e02');
		}
		expect(Object.keys((await (await get('silo/languages')).json()).episodes)).toEqual(['s01e02']);
		for (const code of ['s01e02', 's1e2']) expect((await get(`silo/${code}/players`)).status).toBe(200);
	});
});

describe('sources that only have a player of their own', () => {
	const player = (alias: string, embedUrl: string, language: string) => ({ alias, provider: alias, label: alias, language, embedUrl });
	const showOf = (players: ReturnType<typeof player>[]) => ({
		slug: 'john-wick-2', title: 'John Wick 2', mediaType: 'movie',
		episodes: [{
			id: 'm', seasonNumber: 1, episodeNumber: 1, episodeCode: 'movie', episodeTitle: null, selectedPlayerAlias: 'voe',
			players
		}]
	});
	const all = [
		player('voe', 'https://voe.sx/e/1', 'CZ dabing'),
		player('vidlink', 'https://vidlink.pro/movie/324552', 'EN dab/tit'),
		player('videasy', 'https://player.videasy.org/movie/324552', 'EN dab/tit'),
		player('primewire', 'https://www.primewire.pw/movie/324552', 'EN dab/tit'),
		player('byse', 'https://bysekoze.com/e/1', 'SK dabing')
	];
	const get = async (path: string, players = all) => {
		const backend = legacyBackend('http://legacy.local', (async (input: RequestInfo | URL, init?: RequestInit) => {
			const { pathname } = new URL(String(input));
			if (pathname === '/api/provider-import') return Response.json({ show: showOf(players) });
			if (pathname === '/api/provider-modules') return Response.json({ modules: [] });
			const { activePlayerAlias } = JSON.parse(String(init?.body));
			if (activePlayerAlias !== 'voe') return Response.json({ error: 'Gone.' }, { status: 422 });
			return Response.json({ playbackUrl: '/media/voe', streamType: 'hls' });
		}) as typeof fetch);
		const response = (await backend.handle(new Request(`http://web.local/api/titles/bombuj/movie/john-wick-2${path && `/movie/${path}`}`), ''))!;
		return { status: response.status, ...(await response.json()) };
	};

	it('are left out of the sources and the languages', async () => {
		const { players } = await get('players');
		expect(players.map((p: { id: string }) => p.id)).toEqual(['voe']);
		const { languages } = await get('play');
		expect(languages).toHaveLength(1);
	});
	it('are never played', async () => {
		expect(await get('play')).toMatchObject({ id: 'voe', kind: 'hls' });
		expect(await get('play?source=vidlink')).toMatchObject({ status: 422 });
		expect(await get('play?lang=en')).toMatchObject({ status: 422 });
	});
	it('do not make a title playable', async () => {
		expect((await get('', [player('vidlink', 'https://vidlink.pro/movie/324552', 'EN dab/tit')])).playable).toBe(false);
	});
});

describe('subtitles the resolver finds', () => {
	const play = async (listed?: string, found?: string) => {
		const backend = legacyBackend('http://legacy.local', (async (input: RequestInfo | URL) => {
			const { pathname } = new URL(String(input));
			if (pathname === '/api/provider-modules') return Response.json({ modules: [] });
			if (pathname === '/api/provider-import') return Response.json({ show: {
				slug: 'podfukari-2', title: 'Podfukáři 2', mediaType: 'movie',
				episodes: [{
					id: 'm', seasonNumber: 1, episodeNumber: 1, episodeCode: 'movie', episodeTitle: null, selectedPlayerAlias: 'voe',
					players: [{ alias: 'voe', provider: 'voe', label: 'voe', language: 'CZ titulky', embedUrl: 'https://voe.sx/e/1', subtitlesUrl: listed }]
				}]
			} });
			return Response.json({ playbackUrl: '/media/voe', streamType: 'hls', subtitlesUrl: found });
		}) as typeof fetch);
		const response = (await backend.handle(new Request('http://web.local/api/titles/bombuj/movie/podfukari-2/movie/play'), ''))!;
		return (await response.json()).subtitles.map((s: { url: string }) => s.url);
	};
	const proxied = (url: string) => `/api/subtitle-proxy?url=${encodeURIComponent(url)}`;

	it('reach the player, before the ones the source listed', async () => {
		expect(await play(undefined, 'https://captions.example/found.vtt')).toEqual([proxied('https://captions.example/found.vtt')]);
		expect(await play('https://captions.example/listed.vtt', 'https://captions.example/found.vtt')).toEqual([proxied('https://captions.example/found.vtt')]);
	});
	it('fall back to the listed ones, or to none', async () => {
		expect(await play('https://captions.example/listed.vtt')).toEqual([proxied('https://captions.example/listed.vtt')]);
		expect(await play()).toEqual([]);
	});
});

describe('sources that only say which subtitles they have', () => {
	const player = (alias: string, language: string) => ({ alias, provider: alias, label: alias, language, embedUrl: `https://${alias}.example/e/1` });
	const get = async (path: string) => {
		const backend = legacyBackend('http://legacy.local', (async (input: RequestInfo | URL, init?: RequestInit) => {
			if (new URL(String(input)).pathname === '/api/provider-import') return Response.json({ show: {
				slug: 'konklave-2024', title: 'Konkláve', mediaType: 'movie',
				episodes: [{
					id: 'm', seasonNumber: 1, episodeNumber: 1, episodeCode: 'movie', episodeTitle: null, selectedPlayerAlias: 'dub',
					players: [player('dub', 'CZ dabing'), player('czech', 'CZ/SK titulky'), player('english', 'EN titulky')]
				}]
			} });
			const { activePlayerAlias } = JSON.parse(String(init?.body));
			return Response.json({ playerAlias: activePlayerAlias, playbackUrl: `/media/${activePlayerAlias}`, streamType: 'mp4' });
		}) as typeof fetch);
		return (await backend.handle(new Request(`http://web.local/api/titles/bombuj/movie/konklave-2024/movie/${path}`), ''))!.json();
	};

	it('have the voices the film was made with', async () => {
		const { players } = await get('players?original=en');
		expect(players.map((p: { language: { label: string } }) => p.language.label)).toEqual([
			'CZ dabing', 'English audio + CZ/SK subtitles', 'English audio + EN subtitles'
		]);
		expect(await get('play?lang=en&original=en')).toMatchObject({ id: 'czech' });
		expect(await get('play?lang=en')).toMatchObject({ error: expect.any(String) });
		expect(await get('play?lang=en&original=ko')).toMatchObject({ error: expect.any(String) });
	});
});
