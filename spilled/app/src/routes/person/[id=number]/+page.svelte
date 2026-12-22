<script lang="ts">
	import Cards from '#lib/ui/Cards.svelte';
	import { tmdbCard } from '#lib/ui/cards.ts';
	import Picture from '#lib/ui/Picture.svelte';
	import QueryState from '#lib/ui/QueryState.svelte';

	let { data } = $props();
	const person = $derived(data.person.data);
</script>

<svelte:head><title>{person ? `${person.name} · ` : ''}Spilled Cinema</title></svelte:head>
<main>
	<QueryState query={data.person} />
	{#if person}
		<h1>{person.name}</h1>
		<Picture url={person.photo} role="poster-large" sizes="342px" width={342} height={513} priority />
		<p>{[person.knownFor, person.born, person.place].filter(Boolean).join(' · ')}</p>
		<p>{person.biography ?? ''}</p>
		<Cards cards={person.credits.map(tmdbCard)} />
	{/if}
</main>
