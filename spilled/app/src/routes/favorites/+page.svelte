<script lang="ts">
	import Page from '#lib/ui/Page.svelte';
	import Shelf from '#lib/ui/Shelf.svelte';

	let { data } = $props();
	const { vault } = $derived(data);
	const favorites = $derived(vault.playable.filter((item) => item.favorite));
	const items = $derived(vault.settled || favorites.length ? favorites : undefined);
</script>

<Page title="Favorites" art={items?.find((item) => item.backdrop)?.backdrop}>
	<Shelf
		title="Your picks"
		{items}
		missing={vault.missing.filter((item) => item.favorite)}
		empty={{ title: 'No favorites yet', text: 'Press the heart of a film or series to keep it here.' }}
	/>
</Page>
