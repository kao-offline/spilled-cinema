<script lang="ts">
	import type { Snippet } from 'svelte';
	import Flag from './Flag.svelte';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';
	import Switch from './Switch.svelte';

	/** One line of a panel. It leads somewhere, does something, or turns something on. */
	interface Props {
		icon?: IconName | undefined;
		label: string;
		value?: string | undefined;
		/** The flag of a language, before the value. */
		flag?: string | undefined;
		note?: string | undefined;
		href?: string | undefined;
		onclick?: (() => void) | undefined;
		/** Makes it a switch. */
		checked?: boolean | undefined;
		onchange?: (on: boolean) => void;
		/** Whether what belongs to it shows below it. */
		expanded?: boolean | undefined;
		busy?: boolean;
		/** A button at its end, apart from the line itself. */
		beside?: Snippet;
		/** A sheet it opens. */
		children?: Snippet;
	}
	let { icon, label, value, flag, note, href, onclick, checked, onchange, expanded, busy = false, beside, children }: Props = $props();
	const isSwitch = $derived(checked !== undefined);
	const leads = $derived(Boolean(href || onclick) && !isSwitch);
</script>

{#snippet inside()}
	{#if icon}<Icon name={icon} />{/if}
	<span class="words">
		<span class="type-label">{label}</span>
		{#if note}<span class="type-small text-soft">{note}</span>{/if}
	</span>
	{#if flag}<Flag id={flag} />{/if}
	{#if value}<span class="value type-small text-soft">{value}</span>{/if}
	{#if isSwitch}<Switch on={checked!} />{/if}
	{#if leads}
		<span class={['more', 'text-soft', { expanded }]}><Icon name={expanded === undefined ? 'chevron-right' : 'chevron-down'} small /></span>
	{/if}
{/snippet}

<li class={{ plain: !icon, opens: expanded !== undefined }}>
	{#if isSwitch}
		<button type="button" class="line" role="switch" aria-checked={checked} onclick={() => onchange?.(!checked)}>
			{@render inside()}
		</button>
	{:else if href}
		<a class="line" {href}>{@render inside()}</a>
	{:else if onclick}
		<button type="button" class="line" {onclick} aria-expanded={expanded} disabled={busy} aria-busy={busy || undefined}>{@render inside()}</button>
	{:else}
		<div class="line">{@render inside()}</div>
	{/if}
	{#if beside}<span class="beside">{@render beside()}</span>{/if}
	{@render children?.()}
</li>

<style>
	li {
		position: relative;
		display: flex;
		align-items: center;
	}
	.beside {
		flex: none;
		padding-right: var(--list-pad);
	}
	li + :global(li)::before {
		content: '';
		position: absolute;
		top: 0;
		right: 0;
		left: calc(var(--list-pad) + var(--icon) + var(--list-icon-gap));
		border-top: 1px solid var(--divider);
	}
	li.plain + :global(li.plain)::before {
		left: var(--list-pad);
	}
	.line {
		display: flex;
		flex: 1;
		min-width: 0;
		min-height: var(--list-row);
		align-items: center;
		gap: var(--list-icon-gap);
		padding: var(--space-m) var(--list-pad);
		border-radius: var(--panel-radius);
		text-align: left;
	}
	a:focus-visible,
	button:focus-visible {
		outline-offset: calc(-1 * var(--focus-width));
	}
	@media (hover: hover) {
		a:hover,
		button:not(:disabled):hover {
			background: var(--hover);
		}
	}
	.opens {
		flex-wrap: wrap;
	}
	.opens .line {
		flex-basis: 100%;
	}
	.more {
		transition: rotate var(--time-quick);
	}
	.expanded {
		rotate: 180deg;
	}
	.words {
		display: grid;
		flex: 1;
		min-width: 0;
	}
	.value {
		flex: none;
		max-width: 50%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.more {
		margin-left: calc(-1 * var(--space-2xs));
	}
	[aria-busy='true'] {
		opacity: 0.6;
	}
</style>
