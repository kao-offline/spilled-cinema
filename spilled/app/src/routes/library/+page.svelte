<script lang="ts">
	import { fold } from '#lib/api/format.ts';
	import Cards from '#lib/ui/Cards.svelte';
	import { itemCard } from '#lib/ui/cards.ts';

	let { data } = $props();
	let filter = $state('');
	const shown = $derived(data.vault.list.filter((item) => fold(item.title).includes(fold(filter))));
</script>

<svelte:head><title>Vault · Spilled Cinema</title></svelte:head>
<main>
	<h1>Vault</h1>
	<label>Filter <input type="search" bind:value={filter} /></label>
	{#if data.vault.loaded && !data.vault.list.length}<p>Nothing here yet.</p>{/if}
	<Cards cards={shown.map(itemCard)} eager={6} />
</main>
