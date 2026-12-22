import { navigating } from '$app/state';
import { onDestroy } from 'svelte';
import { isHydrated } from '#lib/api/load.ts';

/**
 * Lets a screen show its top first and the rest one frame later, so a tap is answered
 * sooner. A page from the server is complete at once, and so is one we go back to: its
 * scroll position needs the full height.
 */
export function later(): { readonly now: boolean } {
	let now = $state(!isHydrated() || navigating.type === 'popstate');
	if (!now) {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const show = () => (now = true);
		const frame = requestAnimationFrame(() => (timer = setTimeout(show)));
		// Frames stop in a hidden tab.
		const fallback = setTimeout(show, 500);
		onDestroy(() => {
			cancelAnimationFrame(frame);
			clearTimeout(timer);
			clearTimeout(fallback);
		});
	}
	return {
		get now() {
			return now;
		}
	};
}
