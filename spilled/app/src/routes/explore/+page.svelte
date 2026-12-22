<script lang="ts">
	import Cards from '#lib/ui/Cards.svelte';
	import { tmdbCard } from '#lib/ui/cards.ts';
	import QueryState from '#lib/ui/QueryState.svelte';

	let { data } = $props();
</script>

<svelte:head><title>Explore · Spilled Cinema</title></svelte:head>
<main>
	<h1>Explore</h1>
	<QueryState query={data.discover} />
	{#if data.discover.data?.enabled === false}
		<p>This server has no TMDB key, so there is nothing to explore yet.</p>
	{/if}
	{#each data.discover.data?.rails ?? [] as rail, i (rail.id)}
		<section>
			<h2>{rail.title}</h2>
			<Cards cards={rail.items.map(tmdbCard)} eager={i === 0 ? 6 : 0} />
		</section>
	{/each}
</main>
