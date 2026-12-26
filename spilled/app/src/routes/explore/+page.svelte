<script lang="ts">
	import { placesToWatch } from '#lib/api/format.ts';
	import { listOf } from '#lib/here.svelte.ts';
	import { suggestionCard, suggestionStill } from '#lib/ui/cards.ts';
	import NoSources from '#lib/ui/NoSources.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Row from '#lib/ui/Row.svelte';
	import Swap from '#lib/ui/Swap.svelte';
	import Tabs from '#lib/ui/Tabs.svelte';
	import { suggestions } from '#lib/watchable.ts';

	let { data } = $props();
	const TABS = [
		{ id: 'all', label: 'For you' },
		{ id: 'movie', label: 'Films' },
		{ id: 'series', label: 'Series' }
	];
	let kind = $state<'all' | 'movie' | 'series'>('all');
	const list = $derived(listOf(data.watchable));
	const rails = $derived(suggestions(list, data.discover.data, kind));
	const art = $derived(rails?.flatMap((rail) => rail.items).find((item) => item.backdrop)?.backdrop);
</script>

<Page title="Explore" {art}>
	<NoSources providers={data.providers} />
	{#if !data.providers?.data || placesToWatch(data.providers.data).length}
		{#if kind !== 'all' || rails?.length !== 0}
			<Tabs label="Kind" tabs={TABS} selected={kind} onselect={(id) => (kind = id as typeof kind)} />
		{/if}
		<Swap of={kind}>
			<!-- Wide pictures and posters take turns. -->
			{#each rails ?? [] as rail, n (rail.id)}
				{const still = $derived(n % 2 === 0)}
				<Row
					title={rail.title}
					kind={still ? 'still' : 'poster'}
					cards={rail.items.map(still ? suggestionStill : suggestionCard)}
					eager={n === 0 ? 4 : 0}
				/>
			{:else}
				{#if rails}
					<PageState
						title="Nothing to watch here yet"
						text="Films and series show up here as soon as this server can play them."
						state="empty"
					/>
				{:else}
					<Row title="Recently added" kind="still" cards={undefined} />
					<Row title="More" cards={undefined} />
				{/if}
			{/each}
		</Swap>
	{/if}
</Page>
