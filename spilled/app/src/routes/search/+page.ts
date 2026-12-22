import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import type { PageLoad } from './$types';

/** Sources are slow to search, but a shared search link is worth a short wait. */
export const load: PageLoad = async ({ fetch, url }) => {
	const q = url.searchParams.get('q')?.trim() ?? '';
	const results = q.length >= 2 ? reads(fetch).search(q) : undefined;
	if (results) await settle([results]);
	return { q, results };
};
