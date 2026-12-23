import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => {
	const api = reads(fetch);
	const discover = api.discover();
	const watchable = api.watchable();
	await settle([discover, watchable]);
	return { discover, watchable };
};
