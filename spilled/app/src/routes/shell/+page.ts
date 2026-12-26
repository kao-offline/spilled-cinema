import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

/**
 * A page without content that starts the app at whatever address it is shown for. The
 * service worker keeps a copy for when the server can't be reached.
 */
export const ssr = false;
export const prerender = true;
export const load: PageLoad = () => redirect(307, '/');
