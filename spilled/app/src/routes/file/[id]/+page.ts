import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	const files = reads(fetch).files();
	await settle([files]);
	return { id: params.id, files };
};
