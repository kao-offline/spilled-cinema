<script lang="ts" module>
	/** Set by what is a sheet itself: choices open below their line there, not in another sheet. */
	export const INLINE = Symbol('inline choices');
</script>

<script lang="ts" generics="T extends string">
	import { getContext } from 'svelte';
	import type { IconName } from './icons.ts';
	import ListItem from './ListItem.svelte';
	import { unfold } from './motion.ts';
	import Options from './Options.svelte';
	import Sheet from './Sheet.svelte';

	/** A line of a panel that opens a sheet with choices. */
	interface Props {
		icon?: IconName;
		label: string;
		note?: string;
		options: { id: T; label: string; note?: string | undefined; flag?: string | undefined }[];
		selected: T;
		onselect: (id: T) => void;
		/** What it says instead of the chosen option. */
		value?: string;
	}
	let { icon, label, note, options, selected, onselect, value }: Props = $props();
	const inline = getContext<boolean | undefined>(INLINE);
	let open = $state(false);
	const flag = $derived(value ? undefined : options.find(({ id }) => id === selected)?.flag);
	const shown = $derived(value ?? options.find(({ id }) => id === selected)?.label);
</script>

<ListItem {icon} {label} {note} {flag} value={shown} expanded={inline ? open : undefined} onclick={() => (open = !open)}>
	{#if open && inline}
		<div class="below" transition:unfold>
			<div><Options {label} {options} {selected} {onselect} quiet /></div>
		</div>
	{:else if open}
		<Sheet title={label} onclose={() => (open = false)}>
			<Options {label} {options} {selected} {onselect} quiet />
		</Sheet>
	{/if}
</ListItem>

<style>
	.below {
		width: 100%;
	}
	.below > div {
		padding: 0 var(--space-s) var(--space-s);
	}
</style>
