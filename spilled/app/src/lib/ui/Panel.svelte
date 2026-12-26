<script lang="ts">
	import type { Snippet } from 'svelte';
	import Section from './Section.svelte';

	/** A block of list items, with a heading or without. */
	interface Props {
		title?: string;
		note?: string | undefined;
		more?: { label: string; href?: string; onclick?: () => void } | undefined;
		children: Snippet;
	}
	let { title, note, more, children }: Props = $props();
</script>

<Section {title} {more}>
	<ul>{@render children()}</ul>
	{#if note}<p class="type-small text-soft">{note}</p>{/if}
</Section>

<style>
	ul {
		border-radius: var(--panel-radius);
		background: var(--panel);
	}
	p {
		padding-inline: var(--list-pad);
	}
</style>
