<script lang="ts">
	import { day } from '#lib/api/format.ts';
	import { tmdbCard } from '#lib/ui/cards.ts';
	import Page from '#lib/ui/Page.svelte';
	import Portrait from '#lib/ui/Portrait.svelte';
	import Problem from '#lib/ui/Problem.svelte';
	import Row from '#lib/ui/Row.svelte';

	let { data } = $props();
	const person = $derived(data.person.data);
	const about = $derived([person?.knownFor, day(person?.born), person?.place].filter(Boolean).join(' · '));
</script>

<Page
	title={person?.name ?? ' '}
	tab={person?.name ?? ''}
	note={about || ' '}
	art={person?.credits.find((item) => item.backdrop)?.backdrop}
>
	<Problem query={data.person} title="This person didn't load" />
	{#if person || !data.person.error}
		{#if !person || person.photo || person.biography}<Portrait photo={person?.photo} text={person?.biography} />{/if}
		{#if !person || person.credits.length}
			<Row title="Known for" all cards={person?.credits.map(tmdbCard)} eager={6} />
		{/if}
	{/if}
</Page>
