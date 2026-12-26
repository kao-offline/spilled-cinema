import { preloadData } from '$app/navigation';
import { unlockVideo } from './player/element.ts';

const link = (target: EventTarget | null) => {
	const a = (target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
	return a && a.origin === location.origin && !a.target && !a.hasAttribute('download') ? a : null;
};

const plays = (a: HTMLAnchorElement) => /^\/(watch|file|device)\//.test(a.pathname);

/** Moving focus quickly through a list shouldn't load every stop. */
const FOCUS_REST = 80;

/**
 * SvelteKit prefetches on hover and touch. This adds keyboard and TV remote focus, and
 * hands the tap that opens the player to the video element, which needs it for sound.
 */
export function prefetchOnIntent(): () => void {
	const abort = new AbortController();
	const options = { signal: abort.signal, passive: true };
	let timer: ReturnType<typeof setTimeout> | undefined;

	document.addEventListener(
		'focusin',
		(event) => {
			clearTimeout(timer);
			const a = link(event.target);
			if (!a || a.href === location.href || saving()) return;
			timer = setTimeout(() => void preloadData(a.href).catch(() => {}), FOCUS_REST);
		},
		options
	);
	document.addEventListener(
		'click',
		(event) => {
			const a = link(event.target);
			if (a && plays(a) && event.button === 0 && !event.metaKey && !event.ctrlKey) unlockVideo();
		},
		{ signal: abort.signal, capture: true }
	);
	return () => {
		clearTimeout(timer);
		abort.abort();
	};
}

const saving = () =>
	(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
