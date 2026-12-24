import { moveFocus, type Direction } from './spatial.ts';
import { px } from '../design/size.ts';

/** Focus state for the TV's persistent left navigation. */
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
	if (tvDock.from?.isConnected) tvDock.from.focus({ preventScroll: true });
	else focusPage();
}

/** What an arrow of a remote does on a TV. */
export function step(direction: Direction): boolean {
	const now = document.activeElement as HTMLElement | null;
	if (document.querySelector('[aria-modal="true"]')) return moveFocus(direction);
	if (dock()?.contains(now)) {
		if (direction === 'up' || direction === 'down') return moveFocus(direction, dock()!);
		if (direction === 'right') hideDock();
		return true;
	}
	const main = document.querySelector('main');
	if (direction === 'left' && main?.contains(now)) {
		const edge = main.getBoundingClientRect().left + parseFloat(getComputedStyle(main).paddingLeft);
		if (now && now.getBoundingClientRect().left <= edge + px('dock-pad')) return show(now);
		if (moveFocus(direction, main)) return true;
		return show(now ?? undefined);
	}
	if (!moveFocus(direction)) return false;
	if (dock()?.contains(document.activeElement)) {
		tvDock.from = now ?? undefined;
		tvDock.open = true;
	}
	return true;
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

const best = (main: Element) =>
	main.querySelector<HTMLElement>('[data-up-next] a') ??
	main.querySelector<HTMLElement>('[data-first], form input') ??
	main.querySelector<HTMLElement>('a[href], button, input');

let stopSettling = () => {};

/**
 * Puts the focus on the main thing of a new page. While the page is still filling up, that can
 * be replaced, or something better can come, so it looks again until someone uses the remote.
 */
export function focusPage(): void {
	const main = document.querySelector('main');
	if (!main || main.contains(document.activeElement)) return;
	stopSettling();
	tvDock.open = false;
	let chosen: HTMLElement | null = null;
	const choose = () => {
		const now = document.activeElement;
		if (now && now !== document.body && now !== chosen) return stopSettling();
		const next = best(main);
		if (!next || next === now) return;
		chosen = next;
		next.focus({ preventScroll: true });
	};
	const observer = new MutationObserver(choose);
	const timer = setTimeout(() => stopSettling(), 8000);
	const abort = new AbortController();
	stopSettling = () => {
		clearTimeout(timer);
		observer.disconnect();
		abort.abort();
	};
	addEventListener('keydown', () => stopSettling(), { capture: true, signal: abort.signal });
	observer.observe(main, { childList: true, subtree: true });
	choose();
}
