<script lang="ts">
	import { day } from '#lib/api/format.ts';
	import { Here } from '#lib/here.svelte.ts';
	import { suggestionCard } from '#lib/ui/cards.ts';
	import Page from '#lib/ui/Page.svelte';
	import Portrait from '#lib/ui/Portrait.svelte';
	import Problem from '#lib/ui/Problem.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Row from '#lib/ui/Row.svelte';
	import { suggestions } from '#lib/watchable.ts';

	let { data } = $props();
	const person = $derived(data.person.data);
	const here = new Here();
	/** What they are in and can be played here. */
	const credits = $derived(
		person && suggestions(here.list, { enabled: true, rails: [{ id: 'credits', title: '', items: person.credits }] }, 'all', 1)?.find(
			(rail) => rail.id === 'credits'
		)?.items
	);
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
		{#if !person || here.list === undefined || credits}
			<Row title="Watch here" all cards={credits?.map(suggestionCard)} eager={6} />
		{:else if person.credits.length}
			<PageState title="Nothing with them is here right now" state="empty" />
		{/if}
	{/if}
</Page>
