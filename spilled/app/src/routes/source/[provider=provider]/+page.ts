import { error } from '@sveltejs/kit';
import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import { SOURCE_FEEDS } from '#lib/feed.svelte.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params, url }) => {
	const { provider } = params;
	const feeds = SOURCE_FEEDS[provider];
	if (!feeds) error(404, 'There is no such source.');
	const asked = url.searchParams.get('feed');
	const feed = feeds.find((f) => f.id === asked)?.id ?? feeds[0]!.id;
	const q = url.searchParams.get('q')?.trim() ?? '';

	const api = reads(fetch);
	const first = api.feed(provider, feed);
	const results = q.length >= 2 ? api.search(q, provider) : undefined;
	await settle(results ? [results] : [first]);
	return { provider, feeds, feed, first, q, results };
};
