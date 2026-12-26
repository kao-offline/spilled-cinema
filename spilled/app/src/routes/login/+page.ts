import { safeNext } from '#lib/auth/gate.ts';
import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, url }) => {
	const wall = reads(fetch).wall();
	await settle([wall]);
	return { wall, next: safeNext(url.searchParams.get('next')) };
};
