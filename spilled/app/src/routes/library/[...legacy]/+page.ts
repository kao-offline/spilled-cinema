import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

/** Shows used to live at `/library/{slug}` in the old dashboard. */
export const load: PageLoad = ({ params }) => {
	const [slug, episode] = params.legacy.split('/');
	const usable = slug && slug !== 'watch' && !episode && /^[A-Za-z0-9_-]+$/.test(slug);
	redirect(308, usable ? `/title/svetserialu/series/${slug}` : '/library');
};
