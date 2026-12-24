<script lang="ts">
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Glass from '../glass/Glass.svelte';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';
	import Spinner from './Spinner.svelte';

	interface Props extends Omit<HTMLButtonAttributes, 'children' | 'class' | 'style'> {
		icon: IconName;
		/** What it does, for screen readers and as a hint under the pointer. */
		label: string;
		href?: string;
		size?: 'round' | 'small' | 'bar' | 'seek' | 'play';
		busy?: boolean;
		flat?: boolean;
	}
	let { icon, label, href, size = 'round', busy = false, flat = false, ...rest }: Props = $props();
	const other = $derived(rest as Record<string, unknown>);
</script>

<Glass
	as={href ? 'a' : 'button'}
	{href}
	{...href ? {} : { type: 'button' }}
	aria-label={label}
	title={label}
	aria-busy={busy || undefined}
	{flat}
	{...other}
>
	<span class={size}>
		{#if busy}<Spinner />{:else}<Icon name={icon} />{/if}
	</span>
</Glass>

<style>
	span {
		display: grid;
		place-items: center;
		width: var(--size);
		height: var(--size);
		--size: var(--round-size);
	}
	.small {
		--size: var(--small-round-size);
	}
	.bar {
		--size: var(--bar-height);
	}
	.seek {
		--size: var(--player-seek);
	}
	.play {
		--size: var(--player-play);
		--icon: calc(var(--player-play) * 0.4);
	}
</style>
