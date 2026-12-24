<script lang="ts">
	import type { Snippet } from 'svelte';
	import MoreLink from './MoreLink.svelte';

	/** A heading and what it is about. */
	interface Props {
		title?: string;
		more?: { label: string; href?: string; onclick?: () => void } | undefined;
		children: Snippet;
	}
	let { title, more, children }: Props = $props();
	const id = $props.id();
</script>

<section aria-labelledby={title ? id : undefined}>
	{#if title}
		<div class="head">
			<h2 class="type-head" {id}>{title}</h2>
			{#if more}<MoreLink {...more} />{/if}
		</div>
	{/if}
	{@render children()}
</section>

<style>
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--head-gap);
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-m);
	}
</style>
