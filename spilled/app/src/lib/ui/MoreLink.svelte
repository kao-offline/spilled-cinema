<script lang="ts">
	import Icon from './Icon.svelte';

	/** The small words behind a heading, such as "View all". */
	let { label, href, onclick }: { label: string; href?: string; onclick?: () => void } = $props();
</script>

<svelte:element
	this={href ? 'a' : 'button'}
	{href}
	{onclick}
	type={href ? undefined : 'button'}
	role={href ? undefined : 'button'}
	class="type-small"
>
	{label}<Icon name="chevron-right" small />
</svelte:element>

<style>
	a,
	button {
		display: flex;
		align-items: center;
		gap: var(--space-2xs);
		padding: var(--space-m) var(--space-s) var(--space-m) var(--space-m);
		/* A big place to tap, which takes no room from the heading beside it. */
		margin: calc(-1 * var(--space-m)) calc(-1 * var(--space-s)) calc(-1 * var(--space-m)) 0;
		border-radius: var(--pill);
	}
	@media (hover: hover) {
		a:hover,
		button:hover {
			background: var(--hover);
		}
	}
</style>
