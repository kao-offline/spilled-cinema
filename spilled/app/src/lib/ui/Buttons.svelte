<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Buttons next to each other. */
	let { children }: { children: Snippet } = $props();
</script>

<div>{@render children()}</div>

<style>
	div {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-m);
	}
</style>
