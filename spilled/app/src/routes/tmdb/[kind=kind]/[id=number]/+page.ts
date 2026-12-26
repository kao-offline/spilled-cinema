import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	const match = reads(fetch).tmdbMatch(params.kind, params.id);
	await settle([match]);
	return { match };
};
