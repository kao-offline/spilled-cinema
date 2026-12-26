<script lang="ts">
	import { untrack, type Snippet } from 'svelte';

	/** Part of a page that a choice above it changes. What comes rises a little, except the first time. */
	let { of, children }: { of: string | number | undefined; children: Snippet } = $props();
	const first = untrack(() => of);
	let moved = $state(false);
	$effect.pre(() => {
		if (of !== first) moved = true;
	});
</script>

{#key of}
	<div class={{ moved }}>{@render children()}</div>
{/key}

<style>
	div {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--section-gap);
	}
	.moved {
		animation: rise var(--time-calm) var(--time-ease);
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(var(--rise));
		}
	}
</style>
