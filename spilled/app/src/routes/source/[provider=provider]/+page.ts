import { error } from '@sveltejs/kit';
import { reads } from '#lib/api/index.ts';
import { providerName } from '#lib/api/format.ts';
import { settle } from '#lib/api/load.ts';
import { providerFilters } from '#lib/source-filters.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params, url, parent }) => {
	const { providers, session } = await parent();
	if (providers) await settle([providers]);
	const source = providers?.data?.find((p) => p.id === params.provider);
	if (!source) {
		const failure = providers?.error ?? session.error;
		if (!providers?.data || failure) {
			const pending = Boolean(providers?.loading || session.loading);
			return {
				source: { id: params.provider, label: providerName(params.provider, providers?.data) },
				feeds: [],
				feed: undefined,
				q: url.searchParams.get('q')?.trim() ?? '',
				first: undefined,
				results: undefined,
				sourcePending: pending,
				selection: undefined,
				sourceError: failure?.message ?? (pending ? undefined : 'The server did not provide this source.')
			};
		}
		error(404, 'There is no such source on this server.');
	}
	const feeds = source.feeds ?? [];
	const asked = url.searchParams.get('feed');
	const selection = providerFilters(source.id, feeds, url);
	const feed = selection ? selection.feed : (feeds.find((f) => f.id === asked) ?? feeds[0])?.id;
	const q = url.searchParams.get('q')?.trim() ?? '';

	const api = reads(fetch);
	const first = feed ? api.feed(source.id, feed) : undefined;
	const results = q.length >= 2 ? api.search(q, source.id) : undefined;
	await settle([results ?? first].filter((query) => query !== undefined));
	return { source, feeds, feed, first, q, results, selection, sourcePending: false, sourceError: undefined };
};
