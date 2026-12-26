import type { AudioFilter, KindFilter } from './feed.svelte.ts';

/** The lists for each choice. An older server has only the last one, and the page filters it. */
const SVETSERIALU = {
	new: ['new-episodes'],
	subtitled: ['subtitled-episodes', 'new-episodes'],
	dubbed: ['dubbed-episodes', 'new-episodes']
};
const BOMBUJ = {
	movie: {
		new: ['latest-movies'],
		subtitled: ['subtitled-movies', 'latest-movies'],
		dubbed: ['dubbed-movies', 'latest-movies']
	},
	series: {
		new: ['new-episodes', 'latest-series'],
		subtitled: ['subtitled-episodes', 'latest-series'],
		dubbed: ['dubbed-episodes', 'latest-series']
	}
};

export function providerFilters(provider: string, feeds: readonly { id: string }[], url: URL) {
	if (provider !== 'svetserialu' && provider !== 'bombuj') return undefined;
	const requested = url.searchParams.get('view');
	const view = requested === 'subtitled' || requested === 'dubbed' ? requested : 'new';
	const audio: AudioFilter = view === 'subtitled' ? 'subtitles' : view === 'dubbed' ? 'dubbing' : 'all';
	const kind: KindFilter = provider === 'svetserialu' || url.searchParams.get('kind') === 'series' ? 'series' : 'movie';
	const preferred = provider === 'bombuj' ? BOMBUJ[kind === 'movie' ? 'movie' : 'series'][view] : SVETSERIALU[view];
	const feed = preferred.find((id) => feeds.some((one) => one.id === id));
	return { view, audio, kind, feed, anime: url.searchParams.get('anime') === 'yes' };
}

/** Preserve the other choices when changing one filter or returning through browser history. */
export function sourceFilterHref(url: { readonly href: string }, changes: Record<string, string>) {
	const next = new URL(url.href);
	next.searchParams.delete('feed');
	for (const [key, value] of Object.entries(changes)) {
		if (value) next.searchParams.set(key, value);
		else next.searchParams.delete(key);
	}
	return next.pathname + next.search;
}
