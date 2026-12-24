<script lang="ts">
	import { stills } from '#lib/stills.svelte.ts';
	import { progressCard } from '#lib/ui/cards.ts';
	import Page from '#lib/ui/Page.svelte';
	import Row from '#lib/ui/Row.svelte';
	import Shelf from '#lib/ui/Shelf.svelte';

	let { data } = $props();
	const { vault } = $derived(data);
	/** With the name below the picture here, so the line about it stays out. */
	const going = $derived(vault.upNext.map((p) => progressCard(p, stills.of(p))));
	$effect(() => stills.want(vault.upNext));
</script>

<Page title="My vault">
	{#if going.length}<Row title="Continue watching" kind="still" cards={going} eager={4} />{/if}
	<Shelf
		title="All titles"
		items={vault.settled || vault.playable.length ? vault.playable : undefined}
		missing={vault.missing}
		empty={{
			title: 'Your vault is empty',
			text: 'Press the plus on a film or series to keep it here.'
		}}
	/>
</Page>
