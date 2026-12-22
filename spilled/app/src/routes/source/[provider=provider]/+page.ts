import { error } from '@sveltejs/kit';
import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params, url, parent }) => {
	const { providers } = await parent();
	// Which source this is decides what the page has. It is almost always known already.
	await providers?.ready;
	const source = providers?.data?.find((p) => p.id === params.provider);
	if (!source) error(404, 'There is no such source on this server.');
	const feeds = source.feeds ?? [];
	const asked = url.searchParams.get('feed');
	const feed = (feeds.find((f) => f.id === asked) ?? feeds[0])?.id;
	const q = url.searchParams.get('q')?.trim() ?? '';

	const api = reads(fetch);
	const first = feed ? api.feed(source.id, feed) : undefined;
	const results = q.length >= 2 ? api.search(q, source.id) : undefined;
	await settle([results ?? first].filter((query) => query !== undefined));
	return { source, feeds, feed, first, q, results };
};
