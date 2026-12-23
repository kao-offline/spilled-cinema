import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import type { PageLoad } from './$types';

/** Sources are slow to search, but a shared search link is worth a short wait. */
export const load: PageLoad = async ({ fetch, url }) => {
	const q = url.searchParams.get('q')?.trim() ?? '';
	const api = reads(fetch);
	const results = q.length >= 2 ? api.search(q) : undefined;
	const discover = api.discover();
	await settle([results ?? discover]);
	return { q, results, discover };
};
