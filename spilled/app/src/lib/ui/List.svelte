<script lang="ts">
	import type { Snippet } from 'svelte';
	import MediaItem from './MediaItem.svelte';

	/** `MediaItem`s under each other. While waiting it holds places for some. */
	let { waiting = false, children }: { waiting?: boolean; children?: Snippet } = $props();
</script>

<ul aria-busy={waiting || undefined}>
	{#if waiting}
		{#each { length: 4 }, n (n)}<MediaItem title=" " note="" />{/each}
	{:else}{@render children?.()}{/if}
</ul>

<style>
	ul[aria-busy] {
		animation: breathe var(--time-wait) ease-in-out infinite alternate;
	}
	@keyframes breathe {
		to {
			opacity: 0.55;
		}
	}
</style>
