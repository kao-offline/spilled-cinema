import type { IconName } from './icons.ts';

export type MenuItem = { icon: IconName; label: string; href?: string; onselect?: () => void };

/** What the page on screen adds to the "…" menu. Its first items, above the general ones. */
class PageMenu {
	items = $state.raw<MenuItem[]>([]);
}
export const pageMenu = new PageMenu();

/** Call from a page while it starts. Its items go when it does. */
export function addToMenu(items: () => MenuItem[]): void {
	$effect(() => {
		const mine = items();
		pageMenu.items = mine;
		return () => {
			if (pageMenu.items === mine) pageMenu.items = [];
		};
	});
}
