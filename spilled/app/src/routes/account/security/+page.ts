import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, parent }) => {
	const { session } = await parent();
	const passkeys = session.data?.account ? reads(fetch).passkeys() : undefined;
	if (passkeys) await settle([passkeys]);
	return { passkeys };
};
