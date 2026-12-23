<script lang="ts" module>
	import type { IconName } from './icons.ts';

	export type Action = {
		icon: IconName;
		label: string;
		href?: string;
		onclick?: (event: MouseEvent) => void;
		/** For something that is on or off. Its icon is filled while on. */
		pressed?: boolean;
		expanded?: boolean;
		busy?: boolean;
		disabled?: boolean;
	};
</script>

<script lang="ts">
	import Glass from '../glass/Glass.svelte';
	import Icon from './Icon.svelte';
	import Spinner from './Spinner.svelte';

	/** Several icon buttons that share one pill of glass. */
	let {
		actions,
		size = 'action',
		flat = false,
		label
	}: { actions: Action[]; size?: 'action' | 'small' | 'bar' | 'player' | 'pad'; flat?: boolean; label?: string } = $props();
</script>

<Glass {flat} role={label ? 'group' : undefined} aria-label={label}>
	<div class={size}>
		{#each actions as { icon, label, href, onclick, pressed, expanded, busy, disabled } (label)}
			<svelte:element
				this={href ? 'a' : 'button'}
				{href}
				type={href ? undefined : 'button'}
				{onclick}
				aria-label={label}
				title={label}
				aria-pressed={pressed}
				aria-expanded={expanded}
				aria-busy={busy || undefined}
				disabled={href ? undefined : disabled || busy}
				role={href ? undefined : 'button'}
			>
				{#if busy}<Spinner />{:else}<Icon name={icon} />{/if}
			</svelte:element>
		{/each}
	</div>
</Glass>

<style>
	div {
		display: flex;
		height: var(--action-height);
		padding-inline: var(--space-2xs);
		--cell: calc(var(--action-width) - var(--space-2xs));
	}
	.small {
		height: var(--small-round-size);
		--cell: var(--small-round-size);
	}
	.bar {
		height: var(--bar-height);
		--cell: calc(var(--bar-height) - var(--space-xs));
	}
	.player {
		height: var(--player-options-height);
		padding-inline: var(--space-s);
		--cell: var(--player-option);
	}
	/* As wide as the pad of a remote above it. */
	.pad {
		width: var(--pad-size);
		height: var(--player-options-height);
		padding-inline: var(--space-s);
		--cell: 25%;
	}
	a,
	button {
		display: grid;
		flex: 0 1 auto;
		width: var(--cell);
		min-width: 0;
		place-items: center;
		margin-block: var(--space-2xs);
		border-radius: var(--pill);
		transition: background-color var(--time-quick);
	}
	:focus-visible {
		outline-offset: calc(-1 * var(--focus-width));
	}
	@media (hover: hover) {
		a:hover,
		button:hover {
			background: var(--hover);
		}
	}
	a:active,
	button:active {
		background: var(--selected);
	}
	button:disabled {
		opacity: 0.45;
		cursor: default;
	}
	[aria-pressed='true'] :global(svg) {
		fill: currentColor;
	}
</style>
