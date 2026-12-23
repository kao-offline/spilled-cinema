import { moveFocus, type Direction } from './spatial.ts';

/** On a TV the dock is out of sight until the remote goes down from "Up next", or past the last thing. */
class TvDock {
	open = $state(false);
	/** What had the focus before. */
	from: HTMLElement | undefined;
}
export const tvDock = new TvDock();

const dock = () => document.querySelector<HTMLElement>('nav[aria-label="Main"]');

function show(from: HTMLElement | undefined): boolean {
	const nav = dock();
	if (!nav) return false;
	tvDock.from = from;
	tvDock.open = true;
	// It has to be visible before anything in it can take the focus.
	requestAnimationFrame(() =>
		(nav.querySelector<HTMLElement>('[aria-current]') ?? nav.querySelector('a'))?.focus({ preventScroll: true })
	);
	return true;
}

export function hideDock(): void {
	tvDock.open = false;
	tvDock.from?.focus({ preventScroll: true });
}

/** What an arrow of a remote does on a TV. */
export function step(direction: Direction): boolean {
	const now = document.activeElement as HTMLElement | null;
	if (tvDock.open && dock()?.contains(now)) {
		if (direction === 'left' || direction === 'right') return moveFocus(direction, dock()!);
		hideDock();
		return direction === 'down' ? moveFocus('down') : true;
	}
	if (direction === 'down' && now?.closest('[data-up-next]')) return show(now);
	if (moveFocus(direction)) return true;
	return direction === 'down' && show(now ?? undefined);
}

const ARROWS: Record<string, Direction> = {
	ArrowUp: 'up',
	ArrowDown: 'down',
	ArrowLeft: 'left',
	ArrowRight: 'right'
};

/** Arrow keys move the focus. The player and fields use some of them for themselves. */
export function arrowKey(event: KeyboardEvent): void {
	const direction = ARROWS[event.key];
	if (!direction || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
	const field = (event.target as HTMLElement).closest?.('input, textarea, select');
	if (field && (direction === 'left' || direction === 'right')) return;
	event.preventDefault();
	step(direction);
}

/** Puts the focus on the main thing of a new page. */
export function focusPage(): void {
	tvDock.open = false;
	const main = document.querySelector('main');
	if (!main || main.contains(document.activeElement)) return;
	(main.querySelector<HTMLElement>('[data-first]') ?? main.querySelector<HTMLElement>('a[href], button, input'))?.focus({
		preventScroll: true
	});
}
