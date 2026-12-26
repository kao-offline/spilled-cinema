import { error } from '@sveltejs/kit';
import { reads } from '#lib/api/index.ts';
import { settle } from '#lib/api/load.ts';
import { viewReads, VIEWS } from '#lib/settings/views.ts';
import type { PageLoad } from './$types';

/** Inside the app the settings open over the page someone is on. This is for their own address. */
export const load: PageLoad = async ({ fetch, params, parent }) => {
	if (params.view && !VIEWS.some((view) => view.id === params.view)) error(404, 'Not found');
	const { session } = await parent();
	const shown = viewReads(params.view, session.data, reads(fetch));
	await settle(Object.values(shown).filter((read) => read !== undefined));
	return { shown };
};
