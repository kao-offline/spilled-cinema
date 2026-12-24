<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import type { HTMLAttributes } from 'svelte/elements';
	import { watchBrightness } from './backdrop.ts';
	import type { Lens } from './lens.ts';
	import { GLASS, LOOK, SPRINGS } from '../design/theme.ts';
	import { optics, tintFor } from './material.ts';
	import { press } from './press.ts';
	import { quality } from './quality.svelte.ts';
	import { Spring, animate, whenStill } from './spring.ts';

	interface Props extends HTMLAttributes<HTMLElement> {
		as?: 'div' | 'button' | 'a' | 'nav' | 'search' | 'section';
		href?: string | undefined;
		disabled?: boolean | undefined;
		/** Pixels or CSS. Rounder than half its height makes a pill. */
		radius?: number | string;
		/** As wide as its place, instead of as its content. */
		wide?: boolean;
		/** Blur for a piece that holds text, in pixels. Without it the full look is clear. */
		frost?: number;
		/** How much white lies on the glass behind some of its text, 0 to 1. */
		highlight?: number;
		pressable?: boolean;
		/** On the plain page there is nothing to bend, so it only gets the tint and the rim. */
		flat?: boolean;
		/** The page scrolls by under it. Its words must not read through. */
		floats?: boolean;
		children: Snippet;
	}
	let {
		as = 'div',
		radius = 'var(--pill)',
		wide = false,
		frost = 0,
		highlight = 0,
		pressable = as === 'button' || as === 'a',
		flat = false,
		floats = false,
		children,
		...rest
	}: Props = $props();

	let element = $state<HTMLElement>();
	let surface = $state<HTMLElement>();
	let shine = $state<HTMLElement>();
	let lens: Lens | undefined;
	/** Words of the page are under it. */
	let words = false;
	let size = { width: 0, height: 0, rounded: 0, blur: 0 };

	const { frost: clear, saturation, brightness } = optics(1);
	const SIMPLE = `blur(${2 * GLASS.frost}px) saturate(${1.15 * saturation}) brightness(${brightness})`;

	/** What the browser itself does to the page behind. Without variables: older Safari ignores them here. */
	function cover() {
		if (!surface) return;
		let value = 'none';
		const blur = blurred();
		if (flat) return;
		if (lens) {
			value = `blur(${Math.max(clear, blur)}px) ${lens.filter ?? ''} saturate(${saturation}) brightness(${brightness})`;
		} else if (quality.level !== 'solid') {
			value = blur > 2 * GLASS.frost ? SIMPLE.replace(/^blur\([^)]*\)/, `blur(${blur}px)`) : SIMPLE;
		}
		surface.style.setProperty('-webkit-backdrop-filter', value);
		surface.style.setProperty('backdrop-filter', value);
	}

	const blurred = () => (words ? Math.max(size.blur, LOOK.overTextBlur) : size.blur);

	/** For a piece that is animating: say its size here, in the frame that draws it. */
	export function shape(width: number, height: number, rounded = size.rounded, blur = frost) {
		if (!element) return;
		if (width === size.width && height === size.height && rounded === size.rounded && blur === size.blur) return;
		element.style.width = `${width}px`;
		element.style.height = `${height}px`;
		element.style.borderRadius = `${rounded}px`;
		fit(width, height, rounded, blur);
	}

	const corner = () => parseFloat(getComputedStyle(element!).borderTopLeftRadius) || 0;

	function fit(width: number, height: number, rounded: number, blur: number) {
		size = { width, height, rounded, blur };
		const real = Math.min(rounded, width / 2, height / 2);
		if (!element || real <= 0) return;
		cover();
		lens?.resize(width, height, real, blurred());
	}

	$effect(() => {
		if (!element || flat) return;
		const watched = element;
		const observer = new ResizeObserver(() => {
			const { offsetWidth: width, offsetHeight: height } = watched;
			// `shape` has already dealt with its own changes.
			if (Math.abs(width - size.width) >= 1 || Math.abs(height - size.height) >= 1) fit(width, height, corner(), frost);
		});
		observer.observe(watched);
		return () => observer.disconnect();
	});

	$effect(() => {
		cover();
		if (!surface || flat || quality.level !== 'full') return;
		const on = surface;
		const { engine } = quality;
		let gone = false;
		void (async () => {
			try {
				// Until then the simple look moves, which is cheaper. What moves a new piece is
				// started by its parent, so right after this.
				await tick();
				await whenStill();
				if (gone) return;
				const made =
					engine === 'filter'
						? await (await import('./filter.ts')).filterLens()
						: await (await import('./shader.ts')).shaderLens(on);
				if (gone) return made.destroy();
				lens = made;
				fit(size.width, size.height, size.rounded, size.blur);
			} catch {
				// It keeps the simple look.
			}
		})();
		return () => {
			gone = true;
			lens?.destroy();
			lens = undefined;
			cover();
		};
	});

	// Darker over bright pictures, clearer over dark ones.
	$effect(() => {
		if (!element || !shine || flat || quality.level === 'solid') return;
		const on = shine;
		const tint = new Spring(tintFor(0.75, highlight), SPRINGS.calm);
		const step = (seconds: number) => {
			const moving = tint.step(seconds, 0.004);
			on.style.setProperty('--tint', tint.value.toFixed(3));
			return moving;
		};
		const tell = (level: number, over: boolean) => {
			if (over !== words) {
				words = over;
				fit(size.width, size.height, size.rounded, size.blur);
			}
			const target = Math.max(tintFor(level, highlight), over ? LOOK.overText : 0);
			if (Math.abs(target - tint.target) < 0.02) return;
			// Text has to stay readable at once; clearing up can take its time.
			tint.feel = target > tint.target ? SPRINGS.press : SPRINGS.calm;
			tint.target = target;
			animate(step);
		};
		return watchBrightness(element, tell, floats);
	});

	const pressed: Attachment<HTMLElement> = (node) => (pressable ? press(() => shine)(node) : undefined);
</script>

<svelte:element
	this={as}
	bind:this={element}
	type={as === 'button' ? 'button' : undefined}
	{...rest}
	class={['glass', rest.class, { flat, wide }]}
	style:border-radius={typeof radius === 'number' ? `${radius}px` : radius}
	data-level={quality.level}
	{@attach pressed}
>
	<span
		class="surface"
		bind:this={surface}
		style={flat ? undefined : `-webkit-backdrop-filter:${SIMPLE};backdrop-filter:${SIMPLE}`}
	></span>
	<span class="tint" bind:this={shine}></span>
	<span class="rim"></span>
	<div class="content">{@render children()}</div>
</svelte:element>

<style>
	.glass {
		position: relative;
		display: block;
		width: fit-content;
		color: var(--text);
		text-align: inherit;
		box-shadow: var(--float);
		-webkit-tap-highlight-color: transparent;
	}
	.wide {
		width: 100%;
	}
	.flat {
		box-shadow: none;
	}
	.surface,
	.tint,
	.rim {
		position: absolute;
		inset: 0;
		border-radius: inherit;
		pointer-events: none;
	}
	.surface {
		overflow: hidden;
	}
	.tint {
		background:
			radial-gradient(
				circle var(--glass-glow-size) at var(--at-x, 50%) var(--at-y, 50%),
				rgb(var(--glass-light) / calc(var(--glow, 0) * var(--glass-glow))),
				rgb(var(--glass-light) / calc(var(--glow, 0) * var(--glass-glow) / 4)) 100%
			),
			var(--glass-sheen), rgb(var(--glass-dark) / var(--tint, 0.7));
		/* The faint colours beside the rim, from the user's engine. */
		box-shadow: var(--glass-inside);
	}
	.flat .tint {
		--tint: var(--glass-flat);
	}
	/* Bright where the light meets the edge, and where it leaves on the far side. */
	.rim {
		padding: var(--glass-edge);
		background: var(--glass-rim);
		-webkit-mask:
			linear-gradient(#000 0 0) content-box exclude,
			linear-gradient(#000 0 0);
		mask:
			linear-gradient(#000 0 0) content-box exclude,
			linear-gradient(#000 0 0);
	}
	.glass[data-level='solid']:not(.flat) .tint {
		background: var(--glass-solid);
		box-shadow: none;
	}
	.content {
		position: relative;
		height: 100%;
		text-shadow: var(--text-shadow);
	}
</style>
