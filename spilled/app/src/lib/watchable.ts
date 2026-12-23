import { canPlay, titleHref, tmdbHref, watchHref } from './api/format.ts';
import type { Discover, Kind, Provider, TmdbItem } from './api/types.ts';

/** A film or series that can be played here, with what a card needs. */
export type Watchable = {
	provider: string;
	kind: Kind;
	slug: string;
	title: string;
	tmdbId?: number | undefined;
	year?: string | undefined;
	poster?: string | undefined;
	backdrop?: string | undefined;
	genres: string[];
};

/** What says which title something is about: a saved title, a position in one, a search result. */
export type TitleLike = {
	provider?: string | null;
	kind: string;
	slug?: string | null;
	tmdbId?: number | null;
};
/**
 * The same title when it can be played, or a copy that leads to where it can: something saved
 * from a source that is gone may be among this server's files. Undefined when it can't.
 */
export type Find = <T extends TitleLike>(title: T) => T | undefined;
export const everything: Find = (title) => title;

const key = (source: string, kind: string, id: string | number) => `${source}:${kind}:${id}`;

/**
 * Finds what can be played on this server. `list` is everything that can, or `null` when the
 * server has sources that don't tell, and then what they carry counts as playable.
 * Undefined while it isn't known yet.
 */
export function finder(
	providers: readonly Provider[] | undefined,
	list: readonly Watchable[] | null | undefined
): Find | undefined {
	if (!providers || list === undefined) return undefined;
	const here = new Set((list ?? []).map(({ provider, kind, slug }) => key(provider, kind, slug)));
	const known = new Map((list ?? []).flatMap((item) => (item.tmdbId ? [[key('tmdb', item.kind, item.tmdbId), item]] : [])));
	const sources = new Map(providers.map((p) => [p.id, p.playable]));
	/** Some source may have it, and says so only when asked. */
	const perhaps = list === null && providers.some((p) => p.playable === undefined);
	return (title) => {
		const { provider, kind, slug, tmdbId } = title;
		if (kind === 'file') return title;
		if (provider && slug && provider !== 'tmdb') {
			const silent = sources.has(provider) && sources.get(provider) === undefined;
			if (silent || here.has(key(provider, kind, slug))) return title;
		}
		const id = tmdbId ?? (provider === 'tmdb' ? slug : undefined);
		const there = id ? known.get(key('tmdb', kind, id)) : undefined;
		if (there) return provider === 'tmdb' ? title : { ...title, provider: there.provider, slug: there.slug };
		return perhaps && (!provider || provider === 'tmdb') ? title : undefined;
	};
}

/** A title to show on a card, wherever it was found. */
export type Suggestion = {
	href: string;
	/** Starts it at once. */
	play?: string | undefined;
	kind: Kind;
	title: string;
	tmdbId?: number | undefined;
	year?: string | null | undefined;
	poster?: string | null | undefined;
	backdrop?: string | null | undefined;
	overview?: string | null | undefined;
	rating?: number | null | undefined;
};
export type Rail = { id: string; title: string; items: Suggestion[] };

/** A row with fewer looks like a mistake. */
const LEAST = 3;
const MOST = 20;
const GENRES = 8;

export const fromTmdb = (item: TmdbItem): Suggestion => ({ ...item, href: tmdbHref(item) });

/**
 * Rows of titles that can be played. What is here comes first: the newest, each kind, then
 * genres. After it what TMDB suggests, without the titles that can't be played. Undefined
 * while it isn't known what can.
 */
export function suggestions(
	list: readonly Watchable[] | null | undefined,
	discover: Discover | undefined,
	kind: Kind | 'all' = 'all',
	/** How many a row of TMDB has at least. */
	least = list === null ? 1 : LEAST
): Rail[] | undefined {
	if (list === undefined) return undefined;
	const right = (item: { kind: Kind }) => kind === 'all' || item.kind === kind;
	const here = (list ?? []).filter(right).map((item) => ({
		...item,
		href: titleHref(item),
		play: item.kind === 'movie' ? watchHref(item, 'movie') : undefined
	}));
	const rails: Rail[] = here.length ? [{ id: 'recent', title: 'Recently added', items: here.slice(0, MOST) }] : [];
	const add = (id: string, title: string, some: Suggestion[]) => {
		// The same row twice says nothing.
		if (some.length >= LEAST && some.length < here.length) rails.push({ id, title, items: some.slice(0, MOST) });
	};
	add('movies', 'Films', here.filter((item) => item.kind === 'movie'));
	add('series', 'Series', here.filter((item) => item.kind === 'series'));
	const genres = new Map<string, Suggestion[]>();
	for (const item of here) for (const genre of item.genres) genres.set(genre, [...(genres.get(genre) ?? []), item]);
	[...genres]
		.sort(([, a], [, b]) => b.length - a.length)
		.slice(0, GENRES)
		.forEach(([genre, some]) => add(`genre-${genre}`, genre, some));

	const known = new Map(here.map((item) => [key('tmdb', item.kind, item.tmdbId ?? ''), item]));
	for (const rail of discover?.rails ?? []) {
		const items = rail.items.filter(right).flatMap((item): Suggestion[] => {
			if (list === null) return canPlay(item) ? [fromTmdb(item)] : [];
			const found = known.get(key('tmdb', item.kind, item.tmdbId));
			return found ? [{ ...fromTmdb(item), href: found.href, play: found.play }] : [];
		});
		if (items.length >= least) rails.push({ id: rail.id, title: rail.title, items });
	}
	return rails;
}
