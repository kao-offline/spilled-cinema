import { fraction, itemHref, providerName, titleHref, tmdbHref, watchHref } from '../api/format.ts';
import type { FeedItem, LibraryItem, Progress, Provider, SearchHit, TmdbItem } from '../api/types.ts';
import type { Card } from './Cards.svelte';

const year = (value: string | null | undefined) => value || undefined;

export const feedCard = (item: FeedItem): Card => ({
	id: `${item.provider}:${item.kind}:${item.slug}:${item.code ?? ''}`,
	href: titleHref(item),
	title: item.title,
	note: item.note,
	image: item.image
});

export const tmdbCard = (item: TmdbItem): Card => ({
	id: `${item.kind}:${item.tmdbId}`,
	href: tmdbHref(item),
	title: item.title,
	note: year(item.year),
	image: item.poster
});

export const hitCard = (hit: SearchHit, providers: readonly Provider[] | undefined): Card => ({
	id: `${hit.provider}:${hit.kind}:${hit.slug}`,
	href: titleHref(hit),
	title: hit.title,
	note: [year(hit.years), providerName(hit.provider, providers)].filter(Boolean).join(' · '),
	image: hit.poster
});

export const itemCard = (item: LibraryItem): Card => ({
	id: `${item.provider ?? 'tmdb'}:${item.kind}:${item.slug ?? item.tmdbId}`,
	href: itemHref(item),
	title: item.title,
	note: year(item.years),
	image: item.poster
});

export function progressCard(p: Progress): Card {
	const kind = p.kind === 'movie' ? 'movie' : 'series';
	const href =
		p.provider && p.slug
			? watchHref({ provider: p.provider, kind, slug: p.slug }, p.code)
			: tmdbHref({ kind, tmdbId: p.tmdbId ?? 0 });
	return {
		id: `${p.provider ?? 'tmdb'}:${p.kind}:${p.slug ?? p.tmdbId}`,
		href,
		title: p.title ?? 'Untitled',
		note: kind === 'movie' ? null : [p.label, p.episode].filter(Boolean).join(' · '),
		image: p.poster,
		progress: fraction(p)
	};
}
