<script lang="ts">
	import { tmdbCard, tmdbStill } from '#lib/ui/cards.ts';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Problem from '#lib/ui/Problem.svelte';
	import Row from '#lib/ui/Row.svelte';
	import Tabs from '#lib/ui/Tabs.svelte';

	let { data } = $props();
	const TABS = [
		{ id: 'all', label: 'For you' },
		{ id: 'movie', label: 'Films' },
		{ id: 'series', label: 'Series' }
	];
	let kind = $state('all');
	const discover = $derived(data.discover.data);
	const rails = $derived(
		(discover?.rails ?? [])
			.map((rail) => ({ ...rail, items: rail.items.filter((item) => kind === 'all' || item.kind === kind) }))
			.filter((rail) => rail.items.length)
	);
	const art = $derived(discover?.rails.flatMap((rail) => rail.items).find((item) => item.backdrop)?.backdrop);
</script>

<Page title="Explore" {art}>
	{#if discover?.enabled === false}
		<PageState
			title="Nothing to explore yet"
			text="This server has no TMDB key, so there is nothing to explore yet."
			state="empty"
			action={{ label: 'Search', icon: 'search', href: '/search' }}
		/>
	{:else}
		<Problem query={data.discover} />
		{#if discover || !data.discover.error}
			<Tabs label="Kind" tabs={TABS} selected={kind} onselect={(id) => (kind = id)} />
		{/if}
		<!-- Wide pictures and posters take turns. -->
		{#each rails as rail, n (rail.id)}
			{const still = $derived(n % 2 === 0)}
			<Row
				title={rail.title}
				kind={still ? 'still' : 'poster'}
				cards={rail.items.map(still ? tmdbStill : tmdbCard)}
				eager={n === 0 ? 4 : 0}
			/>
		{:else}
			{#if discover}<PageState title="Nothing here right now" state="empty" />
			{:else if !data.discover.error}
				<Row title="Popular" kind="still" cards={undefined} />
				<Row title="More" cards={undefined} />
			{/if}
		{/each}
	{/if}
</Page>
