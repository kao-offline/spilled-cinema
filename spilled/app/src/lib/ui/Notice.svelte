<script lang="ts">
	import Glass from '../glass/Glass.svelte';

	/** A short message above the dock. Always there for screen readers, which only hear changes. */
	let { text }: { text: string | undefined } = $props();
</script>

<div role="status" aria-live="polite">
	{#if text}
		<Glass radius="var(--field-radius)" floats><p class="type-label">{text}</p></Glass>
	{/if}
</div>

<style>
	div {
		position: fixed;
		z-index: 50;
		bottom: calc(var(--dock-edge) + var(--dock-height) + var(--space-l) + env(safe-area-inset-bottom));
		left: 50%;
		width: max-content;
		max-width: calc(100% - 2 * var(--page-margin));
		transform: translateX(-50%);
		pointer-events: none;
	}
	p {
		padding: var(--space-m) var(--space-xl);
	}
</style>
