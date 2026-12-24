<script lang="ts">
	import { onMount } from 'svelte';
	import { LOOK, SPRINGS } from '../design/theme.ts';
	import { isTv, px } from '../design/size.ts';
	import Droplet from '../glass/Droplet.svelte';
	import Glass from '../glass/Glass.svelte';
	import { Spring, animate, reducedMotion } from '../glass/spring.ts';
	import Icon from './Icon.svelte';
	import type { Place } from './navigation.ts';
	import { Slide } from './slide.svelte.ts';

	/** The main places. It gets out of the way while the page scrolls down. */
	let { places, sources = [], current, open = $bindable(false) }: {
		places: Place[];
		/** Only a TV shows them here. Elsewhere they are at the top. */
		sources?: Place[];
		current: string | undefined;
		/** Whether a TV remote is currently using the navigation. */
		open?: boolean;
	} = $props();

	const all = $derived([
		...places.slice(0, -1).map((place) => ({ ...place, source: false })),
		...sources.map((place) => ({ ...place, source: true })),
		...places.slice(-1).map((place) => ({ ...place, source: false }))
	]);

	const slide = new Slide();
	let dock = $state<HTMLElement>();
	let box = $state<HTMLElement>();
	let glass = $state<Glass>();
	const items: Record<string, HTMLElement | undefined> = $state({});
	$effect(() => {
		const item = current === undefined ? undefined : items[current];
		const element = box;
		if (isTv()) slide.moving = false;
		else slide.to(element, item);
	});

	const small = new Spring(0, SPRINGS.scroll);
	const mix = (from: number, to: number, part: number) => from + (to - from) * part;

	function step(seconds: number): boolean {
		if (isTv()) return false;
		const moving = small.step(seconds);
		if (!dock) return false;
		const part = small.value;
		const item = mix(px('dock-item'), px('dock-small-item'), part);
		const height = mix(px('dock-height'), px('dock-small-height'), part);
		dock.style.setProperty('--now', Math.min(1, Math.max(0, part)).toFixed(3));
		dock.style.setProperty('--now-item', `${item}px`);
		glass?.shape(item * places.length + 2 * px('dock-pad'), height, height / 2);
		return moving;
	}

	/** How far a finger may slip and still mean the place it pressed. */
	const SLIP = 48;

	/**
	 * A finger opens the place it pressed when it lifts. Waiting for the browser's click loses
	 * taps: it drops them when the finger slips, or when the page was still gliding.
	 */
	function taps(element: HTMLElement) {
		let pressed: { id: number; x: number; y: number; link: HTMLElement } | undefined;
		/** Until when the browser's own click for the same tap may still come. */
		let answered = 0;
		const down = (event: PointerEvent) => {
			if (event.pointerType !== 'touch' || !event.isPrimary) return;
			// Also beside the icons, so the small dock is no harder to hit.
			const away = (link: HTMLElement) => {
				const { left, width } = link.getBoundingClientRect();
				return Math.abs(event.clientX - left - width / 2);
			};
			const links = [...element.querySelectorAll<HTMLElement>('a')]
				.filter((link) => link.getClientRects().length)
				.sort((a, b) => away(a) - away(b));
			pressed = links[0] && { id: event.pointerId, x: event.clientX, y: event.clientY, link: links[0] };
		};
		const up = (event: PointerEvent) => {
			if (event.pointerId !== pressed?.id) return;
			const { x, y, link } = pressed;
			pressed = undefined;
			if (Math.hypot(event.clientX - x, event.clientY - y) > SLIP) return;
			link.click();
			answered = performance.now() + 500;
		};
		const cancel = () => (pressed = undefined);
		const click = (event: MouseEvent) => {
			if (!event.isTrusted || performance.now() > answered) return;
			answered = 0;
			event.preventDefault();
			event.stopPropagation();
		};
		element.addEventListener('pointerdown', down);
		element.addEventListener('click', click, true);
		addEventListener('pointerup', up);
		addEventListener('pointercancel', cancel);
		return () => {
			element.removeEventListener('pointerdown', down);
			element.removeEventListener('click', click, true);
			removeEventListener('pointerup', up);
			removeEventListener('pointercancel', cancel);
		};
	}

	onMount(() => {
		let turn = 0;
		let last = 0;
		/** Gets small after some way down, and big as soon as it goes up again. */
		const scrolled = () => {
			if (isTv()) return;
			const top = Math.max(0, Math.min(scrollY, document.documentElement.scrollHeight - innerHeight));
			const down = top > last;
			if (down !== small.target > 0) {
				if (Math.abs(top - turn) > (down ? 40 : 12) || top < 10) {
					small.target = down && top > 40 ? 1 : 0;
					if (reducedMotion()) small.jump(small.target);
					animate(step);
				}
			} else turn = top;
			last = top;
		};
		// Its sizes are the CSS ones again after a turn of the phone.
		const reset = () => small.value && animate(step);
		addEventListener('scroll', scrolled, { passive: true });
		addEventListener('resize', reset);
		return () => {
			removeEventListener('scroll', scrolled);
			removeEventListener('resize', reset);
		};
	});
</script>

<div class={['dock', { open }]} bind:this={dock} {@attach taps}>
	<Glass as="nav" aria-label="Main" radius="var(--dock-radius)" bind:this={glass} highlight={LOOK.highlight} floats pressable>
		<div class={['places', { moving: slide.moving }]} bind:this={box}>
			{#if slide.moving}<Droplet highlight={LOOK.highlight} bind:this={slide.view} />{/if}
			{#each all as { href, label, icon, source } (href)}
				<a
					{href}
					bind:this={items[href]}
					class={{ chosen: href === current, source }}
					aria-current={href === current ? 'page' : undefined}
				>
					<Icon name={icon} />
					<span class="type-dock">{label}</span>
				</a>
			{/each}
		</div>
	</Glass>
</div>

<style>
	.dock {
		position: fixed;
		z-index: 20;
		bottom: max(var(--dock-edge), env(safe-area-inset-bottom));
		left: 50%;
		transform: translateX(-50%);
		/* A finger on it never scrolls the page. */
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
	}
	.places {
		position: relative;
		display: flex;
		height: 100%;
		min-height: var(--dock-small-height);
		padding: var(--dock-pad);
	}
	/* Its full height, until a script makes it smaller. */
	.dock:not([style*='--now']) .places {
		height: var(--dock-height);
	}
	a {
		position: relative;
		display: flex;
		flex: none;
		flex-direction: var(--dock-flow);
		align-items: center;
		justify-content: center;
		width: var(--now-item, var(--dock-item));
		overflow: hidden;
		border-radius: var(--pill);
		--icon: var(--dock-icon);
	}
	a:focus-visible {
		outline-offset: calc(-1 * var(--focus-width));
	}
	span {
		max-width: calc((1 - var(--now, 0)) * 100%);
		max-height: calc((1 - var(--now, 0)) * var(--line-dock));
		margin-left: calc((1 - var(--now, 0)) * var(--dock-label-gap));
		margin-top: calc((1 - var(--now, 0)) * var(--dock-label-drop));
		overflow: hidden;
		white-space: nowrap;
		opacity: calc(1 - var(--now, 0) * 1.8);
	}
	.chosen {
		background: var(--glass-highlight);
	}
	.moving .chosen {
		background: none;
	}
	@media (hover: hover) {
		a:not(.chosen):hover {
			background: var(--hover);
		}
	}
	.source {
		display: none;
	}
	/*
	 * A TV has a slim bar on the left. While the remote is in it, it opens over the page and
	 * shows the names, so the page itself keeps the whole screen.
	 */
	:global([data-size='tv']) .dock {
		top: 50%;
		bottom: auto;
		left: var(--dock-edge);
		transform: translateY(-50%);
	}
	:global([data-size='tv']) .dock::before {
		content: '';
		position: absolute;
		z-index: -1;
		top: -100vh;
		bottom: -100vh;
		left: calc(-1 * var(--dock-edge));
		width: calc(2.4 * var(--dock-open));
		background: linear-gradient(to right, var(--page) 35%, transparent);
		opacity: 0;
		pointer-events: none;
		transition: opacity var(--time-quick);
	}
	:global([data-size='tv']) .dock:focus-within::before {
		opacity: 0.9;
	}
	:global([data-size='tv']) .dock .places {
		flex-direction: column;
		height: auto;
	}
	/* A desktop scroll animation may have left inline dimensions before TV mode was enabled. */
	:global([data-size='tv']) .dock :global(nav) {
		width: fit-content !important;
		height: auto !important;
		border-radius: var(--dock-radius) !important;
	}
	:global([data-size='tv']) a {
		display: flex;
		justify-content: start;
		height: var(--dock-height);
		width: var(--dock-item);
		padding-left: calc((var(--dock-item) - var(--dock-icon)) / 2);
		transition: width var(--time-quick) var(--time-ease);
	}
	:global([data-size='tv']) .dock:focus-within a {
		width: var(--dock-open);
	}
	:global([data-size='tv']) span {
		max-width: none;
		max-height: none;
		margin-left: var(--dock-label-gap);
		margin-top: 0;
		opacity: 0;
		transition: opacity var(--time-quick);
	}
	:global([data-size='tv']) .dock:focus-within span {
		opacity: 1;
	}
</style>
