import { moveFocus, type Direction } from './spatial.ts';
import { goto } from '$app/navigation';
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
export function step(direction: Direction, held = false): boolean {
	const now = document.activeElement as HTMLElement | null;
	if (dialog()) return moveFocus(direction, document, held);
	if (dock()?.contains(now)) {
		if (direction === 'up' || direction === 'down') return moveFocus(direction, dock()!, held);
		if (direction === 'right') hideDock();
		return true;
	}
	const main = document.querySelector('main');
	if (direction === 'left' && main?.contains(now)) {
		const edge = main.getBoundingClientRect().left + parseFloat(getComputedStyle(main).paddingLeft);
		if (now && now.getBoundingClientRect().left <= edge + px('dock-pad')) return held || show(now);
		if (moveFocus(direction, main, held)) return true;
		// Held down, a row stops at its start.
		if (held) return true;
		return show(now ?? undefined);
	}
	// What had the focus is gone: start again at the main thing of the page.
	if (!now || now === document.body) {
		focusPage();
		return true;
	}
	if (!moveFocus(direction, document, held)) return false;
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

const dialog = () => document.querySelector<HTMLElement>('[aria-modal="true"]');

/** One step back: out of what is open, then to the last page, and from Home to the bar. */
export function goBack(): void {
	const open = dialog();
	// It knows how to close itself, wherever the focus went.
	if (open) return void open.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
	if (dock()?.contains(document.activeElement)) return hideDock();
	if (location.pathname === '/') return void show((document.activeElement as HTMLElement | null) ?? undefined);
	if (history.length > 1 && history.state) history.back();
	else void goto('/', { replace: true });
}

/** Holding a button repeats it, but no faster than someone can follow. */
const HOLD = 90;
let last = 0;

/**
 * Every button of a remote, on any page. An infrared receiver such as the one in an Argon case
 * sends them as keys: arrows, Enter for OK, Escape for Back, Home, and C for Menu.
 */
export function remoteKey(event: KeyboardEvent, on: { watching: boolean; menu(): void }): void {
	if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
	const field = (event.target as HTMLElement).closest?.('input:not([type="range"]), textarea, select');
	const take = () => event.preventDefault();
	if (event.key === 'Home' || event.key === 'BrowserHome') {
		take();
		if (!event.repeat) void goto('/');
		return;
	}
	// The player has the others.
	if (on.watching) return;
	const direction = ARROWS[event.key];
	if (direction) {
		if (field && (direction === 'left' || direction === 'right')) return;
		take();
		if (event.repeat && event.timeStamp - last < HOLD) return;
		last = event.timeStamp;
		step(direction, event.repeat);
	} else if (event.key === 'Escape' || event.key === 'GoBack') {
		take();
		if (!event.repeat) goBack();
	} else if (event.key === 'ContextMenu' || (event.key.toLowerCase() === 'c' && !field)) {
		take();
		if (event.repeat) return;
		if (dialog()) goBack();
		else on.menu();
	} else if (event.key === 'Enter') {
		// Held down it would press what comes next too.
		if (event.repeat) take();
		else if (!document.activeElement || document.activeElement === document.body) {
			take();
			focusPage();
		}
	}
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
