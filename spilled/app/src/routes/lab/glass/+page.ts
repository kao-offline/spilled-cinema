import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

/** The lab draws with the browser only, and normal builds leave it out. */
export const ssr = false;

export const load: PageLoad = async () => {
	if (__LAB__) return { Lab: (await import('../../../../lab/Lab.svelte')).default };
	error(404, 'Not found');
};
