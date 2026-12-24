import type { AudioFilter, KindFilter } from './feed.svelte.ts';

export function providerFilters(provider: string, feeds: readonly { id: string }[], url: URL) {
	if (provider !== 'svetserialu' && provider !== 'bombuj') return undefined;
	const requested = url.searchParams.get('view');
	const view = requested === 'subtitled' || requested === 'dubbed' ? requested : 'new';
	const audio: AudioFilter = view === 'subtitled' ? 'subtitles' : view === 'dubbed' ? 'dubbing' : 'all';
	const kind: KindFilter = provider === 'svetserialu' || url.searchParams.get('kind') === 'series' ? 'series' : 'movie';
	const preferred = provider === 'bombuj' ? `latest-${kind === 'movie' ? 'movies' : 'series'}`
		: view === 'subtitled' && feeds.some(({ id }) => id === 'subtitled-episodes') ? 'subtitled-episodes' : 'new-episodes';
	const feed = feeds.find(({ id }) => id === preferred)?.id;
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
