<script lang="ts">
	import Button from './Button.svelte';
	import type { IconName } from './icons.ts';

	/** Nothing to show, or something went wrong: what it means and what to do. */
	interface Props {
		title: string;
		text?: string | undefined;
		/** Something went wrong, so screen readers say it at once. */
		alert?: boolean;
		action?: { label: string; icon?: IconName; href?: string; onclick?: () => void; busy?: boolean } | undefined;
		/** Tells tests and scripts which state this is. */
		state?: string;
	}
	let { title, text, alert = false, action, state }: Props = $props();
</script>

<div role={alert ? 'alert' : undefined} data-state={state}>
	<p class="type-head">{title}</p>
	{#if text}<p class="type-body text-muted">{text}</p>{/if}
	{#if action}
		{const { label, ...rest } = $derived(action)}
		<span><Button flat {...rest}>{label}</Button></span>
	{/if}
</div>

<style>
	div {
		display: grid;
		justify-items: start;
		gap: var(--space-m);
		padding: var(--space-xl);
		border-radius: var(--panel-radius);
		background: var(--panel);
	}
	span {
		margin-top: var(--space-m);
	}
</style>
