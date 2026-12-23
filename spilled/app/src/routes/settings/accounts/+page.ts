import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, parent }) => {
	const { session } = await parent();
	const accounts = session.data?.account?.role === 'owner' ? reads(fetch).accounts() : undefined;
	if (accounts) await settle([accounts]);
	return { accounts };
};
