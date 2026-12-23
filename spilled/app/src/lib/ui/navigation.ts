import { placesToWatch } from '#lib/api/format.ts';
import type { Provider, Session } from '#lib/api/types.ts';

export interface Place {
	href: string;
	label: string;
}

/**
 * What the navigation holds, in order. The one list to change when a design is approved:
 * the layout only draws it. `main` is always in sight, `more` may sit behind a menu.
 */
export function navigation(session: Session | undefined, providers: readonly Provider[] | undefined) {
	const main: Place[] = [
		{ href: '/', label: 'Home' },
		{ href: '/library', label: 'Vault' },
		{ href: '/favorites', label: 'Favorites' },
		{ href: '/explore', label: 'Explore' }
	];
	const more: Place[] = [
		...placesToWatch(providers).map(({ id, label }) => ({ href: `/source/${id}`, label })),
		{ href: '/downloads', label: 'Downloads' },
		{ href: '/search', label: 'Search' },
		{ href: '/settings', label: 'Settings' }
	];
	if (session?.account) more.push({ href: '/profiles', label: 'Profiles' });
	else if (session) more.push({ href: '/login', label: 'Sign in' });
	return { main, more };
}
