<script lang="ts" module>
	/** Two screens above and below what is seen. */
	const ROOM = '200% 0px';
	const seats = new WeakMap<Element, (near: boolean) => void>();
	let observer: IntersectionObserver | undefined;
	/** One for all: hundreds of cards don't need hundreds of them. */
	function watch(seat: HTMLElement, tell: (near: boolean) => void): () => void {
		observer ??= new IntersectionObserver(
			(entries) => {
				for (const { target, isIntersecting } of entries) seats.get(target)?.(isIntersecting);
			},
			{ rootMargin: ROOM }
		);
		seats.set(seat, tell);
		observer.observe(seat);
		return () => observer?.unobserve(seat);
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';

	/** A place in a long list. Far from the screen it is empty, so pictures there take no memory. */
	let { children }: { children: Snippet } = $props();
	let near = $state(true);
	/** As high as what was in it, so nothing moves. */
	let height = $state<number>();

	const place = (seat: HTMLElement) =>
		watch(seat, (now) => {
			// What a keyboard is on stays.
			if (now === near || (!now && seat.contains(document.activeElement))) return;
			height = now ? undefined : seat.offsetHeight;
			near = now;
		});
</script>

<li {@attach place} style:height={height === undefined ? undefined : `${height}px`}>
	{#if near}{@render children()}{/if}
</li>

<style>
	li {
		min-width: 0;
	}
</style>
