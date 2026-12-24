<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Glass from '../glass/Glass.svelte';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';
	import Spinner from './Spinner.svelte';

	interface Props extends Omit<HTMLButtonAttributes, 'children' | 'class' | 'style'> {
		/** White, or glass. A page has one white button at most. */
		kind?: 'primary' | 'glass';
		/** Makes it a link. */
		href?: string;
		icon?: IconName;
		/** `main` is the wide one of a title's page, `wide` fills its place. */
		size?: 'normal' | 'main' | 'wide';
		/** Something is on its way: it says so and can't be pressed again. */
		busy?: boolean;
		/** On the plain page, where there is nothing for glass to bend. */
		flat?: boolean;
		children: Snippet;
	}
	let {
		kind = 'glass',
		href,
		icon,
		size = 'normal',
		busy = false,
		flat = false,
		disabled = false,
		type = 'button',
		children,
		...rest
	}: Props = $props();
	const off = $derived(disabled || busy);
	/** Attributes of a button also fit a link here. */
	const other = $derived(rest as Record<string, unknown>);
</script>

{#snippet inside()}
	<span class={['inside', size, kind, { off }]}>
		{#if busy}<Spinner />{:else if icon}<Icon name={icon} />{/if}
		<span class="type-action">{@render children()}</span>
	</span>
{/snippet}

{#if kind === 'primary'}
	<svelte:element
		this={href ? 'a' : 'button'}
		{href}
		type={href ? undefined : type}
		disabled={href ? undefined : off}
		aria-busy={busy || undefined}
		{...other}
		class={['primary-button', size]}
	>
		{@render inside()}
	</svelte:element>
{:else}
	<Glass
		as={href ? 'a' : 'button'}
		{href}
		{...href ? {} : { type, disabled: off }}
		aria-busy={busy || undefined}
		wide={size === 'wide'}
		{flat}
		{...other}
	>
		{@render inside()}
	</Glass>
{/if}

<style>
	.primary-button {
		display: block;
		width: fit-content;
		border-radius: var(--pill);
		background: var(--primary);
		color: var(--ink);
		text-shadow: none;
		transition:
			scale var(--time-quick) var(--time-ease),
			background-color var(--time-quick);
	}
	.primary-button.wide {
		width: 100%;
	}
	.primary-button:hover {
		background: var(--primary-hover);
	}
	.primary-button:active {
		scale: 1.02;
	}
	.inside {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-s);
		min-width: var(--button-width);
		height: var(--button-height);
		padding-inline: var(--button-pad);
		white-space: nowrap;
	}
	.glass {
		height: var(--action-height);
	}
	.wide {
		min-width: 0;
	}
	.glass.wide {
		height: var(--button-height);
	}
	.main {
		min-width: var(--main-button-width);
	}
	.off {
		opacity: 0.6;
	}
</style>
