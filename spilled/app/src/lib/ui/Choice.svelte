<script lang="ts" generics="T extends string">
	import type { IconName } from './icons.ts';
	import ListItem from './ListItem.svelte';
	import Options from './Options.svelte';
	import Sheet from './Sheet.svelte';

	/** A line of a panel that opens a sheet with choices. */
	interface Props {
		icon?: IconName;
		label: string;
		note?: string;
		options: { id: T; label: string; note?: string }[];
		selected: T;
		onselect: (id: T) => void;
		/** What it says instead of the chosen option. */
		value?: string;
	}
	let { icon, label, note, options, selected, onselect, value }: Props = $props();
	let open = $state(false);
	const shown = $derived(value ?? options.find(({ id }) => id === selected)?.label);
</script>

<ListItem {icon} {label} {note} value={shown} onclick={() => (open = true)}>
	{#if open}
		<Sheet title={label} onclose={() => (open = false)}>
			<Options {label} {options} {selected} {onselect} quiet />
		</Sheet>
	{/if}
</ListItem>
