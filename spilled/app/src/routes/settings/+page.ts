import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, parent }) => {
	const { session } = await parent();
	const api = reads(fetch);
	const status = api.status();
	const owner = session.data?.account?.role === 'owner';
	const passkeys = session.data?.account ? api.passkeys() : undefined;
	const accounts = owner ? api.accounts() : undefined;
	const settings = owner ? api.adminSettings() : undefined;
	await settle([status, passkeys, accounts, settings].filter((q) => q !== undefined));
	return { status, passkeys, accounts, settings };
};
