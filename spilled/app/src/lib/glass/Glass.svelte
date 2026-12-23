<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import type { HTMLAttributes } from 'svelte/elements';
	import { watchBrightness } from './backdrop.ts';
	import type { Lens } from './lens.ts';
	import { GLASS, LOOK, optics, tintFor } from './material.ts';
	import { press } from './press.ts';
	import { quality } from './quality.svelte.ts';
	import { FEEL, Spring, animate, whenStill } from './spring.ts';

	interface Props extends HTMLAttributes<HTMLElement> {
		as?: 'div' | 'button' | 'nav' | 'search';
		/** Rounder than half its height makes a pill. */
		radius?: number;
		/** Blur for a piece that holds text, in pixels. Without it the full look is clear. */
		frost?: number;
		/** How much white lies on the glass behind some of its text, 0 to 1. */
		highlight?: number;
		pressable?: boolean;
		children: Snippet;
	}
	let {
		as = 'div',
		radius = 999,
		frost = 0,
		highlight = 0,
		pressable = as === 'button',
		children,
		...rest
	}: Props = $props();

	let element = $state<HTMLElement>();
	let surface = $state<HTMLElement>();
	let shine = $state<HTMLElement>();
	let lens: Lens | undefined;
	let size = { width: 0, height: 0, rounded: 0, blur: 0 };

	const { frost: clear, saturation, brightness } = optics(1);
	const SIMPLE = `blur(${2 * GLASS.frost}px) saturate(${1.15 * saturation}) brightness(${brightness})`;

	/** What the browser itself does to the page behind. Without variables: older Safari ignores them here. */
	function cover() {
		if (!surface) return;
		let value = 'none';
		if (lens) {
			value = `blur(${Math.max(clear, size.blur)}px) ${lens.filter ?? ''} saturate(${saturation}) brightness(${brightness})`;
		} else if (quality.level !== 'solid') {
			value = size.blur > 2 * GLASS.frost ? SIMPLE.replace(/^blur\([^)]*\)/, `blur(${size.blur}px)`) : SIMPLE;
		}
		surface.style.setProperty('-webkit-backdrop-filter', value);
		surface.style.setProperty('backdrop-filter', value);
	}

	/** For a piece that is animating: say its size here, in the frame that draws it. */
	export function shape(width: number, height: number, rounded = radius, blur = frost) {
		if (!element) return;
		if (width === size.width && height === size.height && rounded === size.rounded && blur === size.blur) return;
		element.style.width = `${width}px`;
		element.style.height = `${height}px`;
		fit(width, height, rounded, blur);
	}

	function fit(width: number, height: number, rounded: number, blur: number) {
		size = { width, height, rounded, blur };
		const real = Math.min(rounded, width / 2, height / 2);
		if (!element || real <= 0) return;
		element.style.borderRadius = `${real}px`;
		cover();
		lens?.resize(width, height, real, blur);
	}

	$effect(() => {
		if (!element) return;
		const watched = element;
		const observer = new ResizeObserver(() => {
			const { offsetWidth: width, offsetHeight: height } = watched;
			// `shape` has already dealt with its own changes.
			if (Math.abs(width - size.width) >= 1 || Math.abs(height - size.height) >= 1) fit(width, height, radius, frost);
		});
		observer.observe(watched);
		return () => observer.disconnect();
	});

	$effect(() => {
		cover();
		if (!surface || quality.level !== 'full') return;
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
				fit(size.width, size.height, parseFloat(element?.style.borderRadius ?? '') || radius, size.blur);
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
		if (!element || !shine || quality.level === 'solid') return;
		const on = shine;
		const tint = new Spring(tintFor(0.75, highlight), FEEL.smooth);
		const step = (seconds: number) => {
			const moving = tint.step(seconds, 0.004);
			on.style.setProperty('--tint', tint.value.toFixed(3));
			return moving;
		};
		return watchBrightness(element, (level) => {
			const target = tintFor(level, highlight);
			if (Math.abs(target - tint.target) < 0.02) return;
			// Text has to stay readable at once; clearing up can take its time.
			tint.feel = target > tint.target ? FEEL.snappy : FEEL.smooth;
			tint.target = target;
			animate(step);
		});
	});

	const pressed: Attachment<HTMLElement> = (node) => (pressable ? press(() => shine)(node) : undefined);
</script>

<svelte:element
	this={as}
	bind:this={element}
	type={as === 'button' ? 'button' : undefined}
	{...rest}
	class={['glass', rest.class]}
	data-level={quality.level}
	style:--angle={`${GLASS.angle + 180}deg`}
	style:--dark={LOOK.tint.join(' ')}
	style:--solid={LOOK.solid.join(' ')}
	style:--lit={LOOK.rim[0]}
	style:--edge={LOOK.rim[1]}
	style:--far={LOOK.rim[2]}
	style:--fringe={LOOK.fringe}
	style:--sheen={LOOK.sheen}
	style:--shine={LOOK.glow}
	{@attach pressed}
>
	<span
		class="surface"
		bind:this={surface}
		style={`-webkit-backdrop-filter:${SIMPLE};backdrop-filter:${SIMPLE}`}
	></span>
	<span class="tint" bind:this={shine}></span>
	<span class="rim"></span>
	<div class="content">{@render children()}</div>
</svelte:element>

<style>
	.glass {
		position: relative;
		box-sizing: border-box;
		margin: 0;
		padding: 0;
		border: 0;
		border-radius: 999px;
		color: #f8fafc;
		background: none;
		font: inherit;
		text-align: inherit;
		box-shadow: 0 10px 30px rgb(0 0 0 / 0.28), 0 1px 3px rgb(0 0 0 / 0.22);
		-webkit-tap-highlight-color: transparent;
	}
	button.glass {
		cursor: pointer;
		touch-action: manipulation;
	}
	.glass:focus-visible {
		outline: 2px solid #f8fafc;
		outline-offset: 3px;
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
				circle 90px at var(--at-x, 50%) var(--at-y, 50%),
				rgb(255 255 255 / calc(var(--glow, 0) * var(--shine))),
				rgb(255 255 255 / calc(var(--glow, 0) * var(--shine) / 4)) 100%
			),
			linear-gradient(var(--angle), rgb(255 255 255 / var(--sheen)), transparent 45%),
			rgb(var(--dark) / var(--tint, 0.7));
	}
	/* Bright where the light meets the edge, and where it leaves on the far side. */
	.rim {
		padding: 1.25px;
		background: linear-gradient(
			var(--angle),
			rgb(255 255 255 / var(--lit)),
			rgb(255 255 255 / var(--edge)) 28%,
			rgb(255 255 255 / var(--edge)) 62%,
			rgb(255 255 255 / var(--far))
		);
		-webkit-mask:
			linear-gradient(#000 0 0) content-box exclude,
			linear-gradient(#000 0 0);
		mask:
			linear-gradient(#000 0 0) content-box exclude,
			linear-gradient(#000 0 0);
	}
	/* The faint colours beside the rim, from the user's engine. */
	.tint {
		box-shadow:
			inset 1.5px 1.5px 2px rgb(103 232 249 / var(--fringe)),
			inset -1.5px -1.5px 2px rgb(244 114 182 / var(--fringe)),
			inset 0 0 12px rgb(255 255 255 / var(--sheen));
	}
	.glass[data-level='solid'] .tint {
		background:
			radial-gradient(
				circle 90px at var(--at-x, 50%) var(--at-y, 50%),
				rgb(255 255 255 / calc(var(--glow, 0) * var(--shine))),
				transparent
			),
			rgb(var(--solid));
		box-shadow: none;
	}
	.content {
		position: relative;
		text-shadow: 0 0 5px rgb(0 0 0 / 0.35);
		height: 100%;
	}
</style>
