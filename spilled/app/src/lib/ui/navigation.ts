import { placesToWatch } from '#lib/api/format.ts';
import type { Provider } from '#lib/api/types.ts';
import type { IconName } from './icons.ts';
import type { Tab } from './Tabs.svelte';

export interface Place {
	href: string;
	label: string;
	icon: IconName;
}

/** The dock, in order. */
export const DOCK: Place[] = [
	{ href: '/', label: 'Home', icon: 'house' },
	{ href: '/library', label: 'Vault', icon: 'library' },
	{ href: '/favorites', label: 'Favorites', icon: 'heart' },
	{ href: '/explore', label: 'Explore', icon: 'compass' },
	{ href: '/account', label: 'Account', icon: 'user' }
];

/** What hangs under each place of the dock. Other pages have no dock. */
const UNDER: Record<string, readonly string[]> = {
	'/': ['/'],
	'/library': ['/library', '/downloads', '/offline', '/history'],
	'/favorites': ['/favorites'],
	'/explore': ['/explore', '/search', '/source'],
	'/account': ['/account']
};

const within = (path: string, base: string) => path === base || (base !== '/' && path.startsWith(`${base}/`));

/** The place in the dock that a page belongs to, or nothing when it has no dock. */
export const dockPlace = (path: string) =>
	Object.keys(UNDER).find((href) => UNDER[href]!.some((base) => within(path, base)));

/** Pages with the logo and the sources at the top. The others have a way back there. */
export const hasLogo = (path: string) =>
	['/', '/library', '/favorites', '/explore', '/source', '/offline'].some((base) => within(path, base));

/** Our own titles, then every source this server reports. */
export const sourceTabs = (providers: readonly Provider[] | undefined): Tab[] => [
	{ id: '/', label: 'Home', href: '/', icon: 'sign' },
	...placesToWatch(providers).filter(({ id }) => id !== 'vidking').map(({ id, label }) => ({
		id: `/source/${id}`,
		label,
		href: `/source/${id}`,
		icon: sourceIcon(id)
	}))
];

function sourceIcon(id: string): IconName {
	if (id === 'library') return 'hard-drive';
	if (id === 'svetserialu') return 'svetserialu';
	if (id === 'bombuj') return 'bombuj';
	return 'layers';
}
