<script lang="ts">
	import Page from '#lib/ui/Page.svelte';
	import Shelf from '#lib/ui/Shelf.svelte';

	let { data } = $props();
	const { vault } = $derived(data);
	const items = $derived(vault.loaded || vault.favorites.length ? vault.favorites : undefined);
</script>

<Page title="Favorites" art={items?.find((item) => item.backdrop)?.backdrop}>
	<Shelf
		title="Your picks"
		{items}
		empty={{ title: 'No favorites yet', text: 'Press the heart of a film or series to keep it here.' }}
	/>
</Page>
