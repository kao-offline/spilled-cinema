import { count, fraction, itemHref, providerName, titleHref, tmdbHref, watchHref } from '../api/format.ts';
import type { FeedItem, Kind, LibraryItem, Progress, Provider, SearchHit } from '../api/types.ts';
import type { Suggestion } from '../watchable.ts';
import type { Card } from './Card.svelte';

/** "Film · 2016" */
const about = (kind: Kind, year?: string | null, ...more: (string | null | undefined)[]) =>
	[kind === 'movie' ? 'Film' : 'Series', year, ...more].filter(Boolean).join(' · ');

export const feedCard = (item: FeedItem): Card => ({
	id: `${item.provider}:${item.kind}:${item.slug}:${item.code ?? ''}`,
	href: titleHref(item),
	title: item.title,
	note: item.note ?? about(item.kind),
	image: item.image
});

export const suggestionCard = (item: Suggestion): Card => ({
	id: item.href,
	href: item.href,
	title: item.title,
	note: about(item.kind, item.year),
	image: item.poster
});
/** The same with its wide picture. */
export const suggestionStill = (item: Suggestion): Card => ({ ...suggestionCard(item), image: item.backdrop ?? item.poster });

export const hitCard = (hit: SearchHit, providers: readonly Provider[] | undefined): Card => ({
	id: `${hit.provider}:${hit.kind}:${hit.slug}`,
	href: titleHref(hit),
	title: hit.title,
	note: about(hit.kind, hit.years, providerName(hit.provider, providers)),
	image: hit.poster
});

export const itemCard = (item: LibraryItem): Card => ({
	id: `${item.provider ?? 'tmdb'}:${item.kind}:${item.slug ?? item.tmdbId}`,
	href: itemHref(item),
	title: item.title,
	note: about(item.kind, item.years),
	image: item.poster
});
export const itemStill = (item: LibraryItem): Card => ({
	...itemCard(item),
	image: item.bannerLogo ?? item.backdrop ?? item.poster
});

const minutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));
/** "S1 E3 · 32 min left" */
export const left = (p: Pick<Progress, 't' | 'd'>) => (p.d > 0 ? `${minutes(p.d - p.t)} min left` : undefined);

/** `still` is the picture of the episode, when it is known. */
export function progressCard(p: Progress, still?: string): Card {
	const kind = p.kind === 'movie' ? 'movie' : 'series';
	const href =
		p.kind === 'file'
			? '/downloads'
			: p.provider && p.slug
				? watchHref({ provider: p.provider, kind, slug: p.slug }, p.code)
				: tmdbHref({ kind, tmdbId: p.tmdbId ?? 0 });
	const begun = p.t > 0 && fraction(p) < 0.9;
	return {
		id: `${p.provider ?? 'tmdb'}:${p.kind}:${p.slug ?? p.tmdbId ?? p.title}`,
		href,
		title: p.title ?? 'Untitled',
		note: [kind === 'movie' ? null : p.label, begun ? left(p) : p.episode].filter(Boolean).join(' · '),
		image: still ?? p.poster,
		progress: fraction(p)
	};
}

/** The line about a saved title: year, then its seasons or that it's a film. */
export const itemAbout = (item: LibraryItem) => [
	item.years,
	item.kind === 'movie' ? 'Film' : item.seasons?.length ? count(item.seasons.length, 'season') : 'Series'
];
