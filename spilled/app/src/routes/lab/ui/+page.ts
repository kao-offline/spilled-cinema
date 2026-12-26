import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

/** Every component in every state. For development: normal builds leave it out. */
export const ssr = false;

export const load: PageLoad = async () => {
	if (__LAB__) return { Ui: (await import('../../../../lab/ui/Ui.svelte')).default };
	error(404, 'Not found');
};
