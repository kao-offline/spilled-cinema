import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	const { provider, kind, slug } = params;
	const ref = { provider, kind, slug } as const;
	const api = reads(fetch);
	const title = api.title(ref);
	const artwork = api.artwork(ref);
	await settle([title, artwork]);
	return { ref, title, artwork };
};
