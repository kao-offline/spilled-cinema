import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, parent }) => {
	const { session } = await parent();
	const api = reads(fetch);
	const jobs = session.data?.account ? api.downloads() : undefined;
	const files = session.data?.capabilities.library || jobs ? api.files() : undefined;
	await settle([jobs, files].filter((q) => q !== undefined));
	return { jobs, files };
};
