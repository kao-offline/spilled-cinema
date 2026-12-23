import { redirect } from '@sveltejs/kit';

/** Where it was before the settings had it. */
export const load = () => redirect(307, '/settings/security');
