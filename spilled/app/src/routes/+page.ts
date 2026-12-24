import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => {
	const api = reads(fetch);
	const feeds = api.feeds();
	const discover = api.discover();
	await settle([feeds, discover]);
	return { feeds, discover };
};
