import type { TransitionConfig } from 'svelte/transition';
import { TIMES } from '../design/theme.ts';
import { reducedMotion } from '../glass/spring.ts';

/** How things made by Svelte come and go. What only CSS moves is in the components. */

const time = (name: 'quick' | 'calm') => parseInt(TIMES[name]);
const out = (t: number) => 1 - (1 - t) ** 3;
/** A little past where it stops, and back. */
const over = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;

/** Opens as high as it is, and closes again. */
export function unfold(node: HTMLElement): TransitionConfig {
	if (reducedMotion()) return { duration: 0 };
	const height = node.offsetHeight;
	return {
		duration: time('calm'),
		easing: out,
		css: (t) => `height:${(t * height).toFixed(1)}px;overflow:hidden;opacity:${t.toFixed(3)}`
	};
}

/** Drops in from above the screen. */
export const drop = (_: Element): TransitionConfig =>
	reducedMotion()
		? { duration: 0 }
		: { duration: time('calm') * 1.3, easing: over, css: (_, away) => `transform:translateY(calc(${(-away).toFixed(4)} * (100% + var(--space-2xl) * 4)))` };

/** Fades, for what holds no glass. */
export const fade = (_: Element): TransitionConfig => ({ duration: time('quick'), css: (t) => `opacity:${t.toFixed(3)}` });

/** Leaves the way it came: down, or to the side. */
export const leave =
	(way: () => 'X' | 'Y', stays: () => boolean) =>
	(_: Element): TransitionConfig =>
		// When the whole page goes, waiting for this would keep the old page on screen.
		reducedMotion() || !stays()
			? { duration: 0 }
			: {
					duration: time('quick') * 1.25,
					easing: (t) => 1 - (1 - t) ** 2,
					css: (_, away) => `transform:translate${way()}(calc(${away.toFixed(4)} * (100% + var(--page-margin))))`
				};
