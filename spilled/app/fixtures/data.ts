import type {
	Discover,
	Episode,
	Feed,
	FeedItem,
	Kind,
	LibraryItem,
	Person,
	SearchHit,
	Title,
	TmdbItem
} from '../src/lib/api/types.ts';

/** Made-up titles in the shapes and amounts a real server sends. Same every time. */

const FIRST = ['Silent', 'Paper', 'Winter', 'Second', 'Hidden', 'Copper', 'Northern', 'Last'];
const SECOND = ['Harbour', 'Orchard', 'Signal', 'Garden', 'Station', 'River', 'Archive', 'Lantern'];
const TEXT =
	'A quiet town keeps a secret that nobody talks about, until a stranger asks the one question everyone has been avoiding. What starts as a favour turns into the longest night of their lives.';

/** Where pictures come from: TMDB's address, or the same paths on this server. */
export type ArtBase = 'https://image.tmdb.org' | '/api/fixture';

export type Entry = { n: number; provider: string; kind: Kind; slug: string; title: string };

const entry = (n: number): Entry => {
	const title = `${FIRST[n % 8]} ${SECOND[Math.floor(n / 8) % 8]}`;
	return {
		n,
		provider: n % 2 ? 'archive' : 'files',
		kind: n % 3 === 2 ? 'movie' : 'series',
		slug: `${title.toLowerCase().replace(' ', '-')}-${n}`,
		title
	};
};

export const ENTRIES = Array.from({ length: 64 }, (_, n) => entry(n));

/** TMDB knows every title, by its number there. */
export const findEntry = (provider: string, kind: string, slug: string) =>
	ENTRIES.find(
		(e) =>
			e.kind === kind &&
			(provider === 'tmdb' ? String(1000 + e.n) === slug : e.provider === provider && e.slug === slug)
	);

export function makeData(art: ArtBase) {
	const poster = (n: number) => `${art}/t/p/original/poster-${n}.jpg`;
	const wide = (n: number) => `${art}/t/p/original/wide-${n}.jpg`;

	const feedItem = (e: Entry, episode: boolean): FeedItem => ({
		provider: e.provider,
		kind: e.kind,
		slug: e.slug,
		title: e.title,
		image: episode ? wide(e.n) : poster(e.n),
		...(episode ? { code: 's01e02', note: 'S1 E2' } : {}),
		audio: e.n % 4 ? ['subtitles'] : ['dubbing', 'subtitles'],
		anime: e.n % 5 === 0
	});
	const of = (provider: string, kind?: Kind) =>
		ENTRIES.filter((e) => e.provider === provider && (!kind || e.kind === kind));

	const rail = (provider: string, kind: Kind, feed: string, title: string, wide: boolean): Feed => ({
		id: `${provider}-${feed}`,
		title,
		wide,
		items: of(provider, kind)
			.slice(0, 20)
			.map((e) => feedItem(e, wide))
	});
	const feeds: Feed[] = [
		rail('files', 'series', 'new-episodes', 'New episodes on My files', true),
		rail('archive', 'movie', 'latest-movies', 'New films on Archive', false),
		rail('archive', 'series', 'latest-series', 'New series on Archive', false)
	];

	const PAGE = 12;
	const feedPage = (provider: string, page: number) => {
		const all = of(provider);
		return {
			items: all.slice((page - 1) * PAGE, page * PAGE).map((e) => feedItem(e, false)),
			next: page * PAGE < all.length ? page + 1 : null
		};
	};

	const tmdb = (e: Entry): TmdbItem => ({
		tmdbId: 1000 + e.n,
		kind: e.kind,
		title: e.title,
		year: String(1990 + (e.n % 35)),
		poster: poster(e.n),
		backdrop: wide(e.n),
		overview: TEXT,
		rating: 6 + (e.n % 30) / 10
	});
	const RAILS = ['Trending this week', 'Popular films', 'Popular series', 'Top rated'];
	const discover: Discover = {
		enabled: true,
		rails: RAILS.map((title, i) => ({
			id: `rail-${i}`,
			title,
			items: ENTRIES.slice(i * 12, i * 12 + 20).map(tmdb)
		}))
	};

	const two = (n: number) => String(n).padStart(2, '0');
	const title = (e: Entry): Title => {
		const episodes = (season: number): Episode[] =>
			Array.from({ length: 8 }, (_, i) => ({
				code: `s${two(season)}e${two(i + 1)}`,
				number: i + 1,
				title: `Chapter ${(season - 1) * 8 + i + 1}`,
				overview: TEXT,
				still: wide(e.n + i),
				airDate: `2025-${two(season)}-${two(i + 10)}`
			}));
		const other = ENTRIES.find((o) => o.n === e.n + 9 && o.kind === e.kind);
		return {
			provider: e.provider,
			providerLabel: e.provider === 'archive' ? 'Archive' : 'My files',
			kind: e.kind,
			slug: e.slug,
			title: e.title,
			altTitle: null,
			description: TEXT,
			years: '2025',
			poster: poster(e.n),
			seasons: e.kind === 'movie' ? [] : [1, 2].map((n) => ({ number: n, episodes: episodes(n) })),
			meta: {
				tmdbId: 1000 + e.n,
				title: e.title,
				overview: TEXT,
				poster: poster(e.n),
				backdrop: wide(e.n),
				year: '2025',
				rating: 7.4,
				runtime: 48,
				genres: ['Drama', 'Mystery'],
				cast: Array.from({ length: 10 }, (_, i) => ({
					id: 500 + i,
					name: `Actor ${i + 1}`,
					role: `Role ${i + 1}`,
					photo: poster(i)
				})),
				directors: ['Director One']
			},
			alternatives: other
				? [
						{
							provider: other.provider,
							providerLabel: 'Other source',
							kind: other.kind,
							slug: other.slug
						}
					]
				: []
		};
	};

	/** What TMDB knows. Of every second series the first two episodes are in the files here. */
	const known = (e: Entry): Title => {
		const { seasons, ...rest } = title(e);
		const here = (code: string) => e.n % 2 === 0 && /^s01e0[12]$/.test(code);
		return {
			...rest,
			provider: 'tmdb',
			providerLabel: 'TMDB',
			slug: String(1000 + e.n),
			seasons: seasons.map((s) => ({
				...s,
				episodes: s.episodes.map((episode) => ({ ...episode, playable: here(episode.code) }))
			})),
			alternatives: [],
			playable: e.kind === 'series' && e.n % 2 === 0
		};
	};

	const hit = (e: Entry): SearchHit => ({
		provider: e.provider,
		kind: e.kind,
		slug: e.slug,
		title: e.title,
		years: '2025',
		poster: poster(e.n)
	});

	const person = (id: number): Person => ({
		id,
		name: `Actor ${id - 499}`,
		biography: TEXT,
		photo: poster(id % 64),
		born: '1980-01-01',
		place: 'Brno',
		knownFor: 'Acting',
		credits: ENTRIES.slice(0, 12).map(tmdb)
	});

	const saved = (e: Entry, at: number): LibraryItem => ({
		provider: e.provider,
		kind: e.kind,
		slug: e.slug,
		tmdbId: 1000 + e.n,
		title: e.title,
		poster: poster(e.n),
		backdrop: wide(e.n),
		years: '2025',
		description: TEXT,
		seasons: title(e).seasons.map((s) => ({
			number: s.number,
			episodes: s.episodes.map(({ code, number, title }) => ({ code, number, title }))
		})),
		at
	});

	return { feeds, feedPage, discover, tmdb, title, known, hit, person, saved, poster, wide };
}
