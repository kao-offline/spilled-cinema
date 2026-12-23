<script lang="ts">
	import { progressCard } from '#lib/ui/cards.ts';
	import Page from '#lib/ui/Page.svelte';
	import Row from '#lib/ui/Row.svelte';
	import Shelf from '#lib/ui/Shelf.svelte';

	let { data } = $props();
	const { vault } = $derived(data);
	/** With the name below the picture here, so the line about it stays out. */
	const going = $derived(vault.upNext.map(progressCard));
</script>

<Page title="My vault">
	{#if going.length}<Row title="Continue watching" kind="still" cards={going} eager={4} />{/if}
	<Shelf
		title="All titles"
		items={vault.loaded || vault.list.length ? vault.list : undefined}
		empty={{
			title: 'Your vault is empty',
			text: 'Films and series you open are kept here, with the place where you stopped.'
		}}
	/>
</Page>
