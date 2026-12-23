<script lang="ts" module>
	/** Stays the same between the vault and the favorites, until the tab closes. */
	const chosen = $state<{ sort: Sort }>({ sort: 'new' });
	type Sort = 'new' | 'name' | 'year';
</script>

<script lang="ts">
	import { fold } from '#lib/api/format.ts';
	import type { LibraryItem } from '#lib/api/types.ts';
	import { itemCard } from './cards.ts';
	import Options from './Options.svelte';
	import PageState from './PageState.svelte';
	import Row from './Row.svelte';
	import Sheet from './Sheet.svelte';
	import Tabs from './Tabs.svelte';

	/** All saved titles of a kind, sorted. */
	interface Props {
		title: string;
		/** Nothing yet: places for them show instead. */
		items: LibraryItem[] | undefined;
		empty: { title: string; text: string };
	}
	let { title, items, empty }: Props = $props();

	const TABS = [
		{ id: 'all', label: 'All' },
		{ id: 'movie', label: 'Films' },
		{ id: 'series', label: 'Series' }
	];
	const SORTS: { id: Sort; label: string }[] = [
		{ id: 'new', label: 'Recently added' },
		{ id: 'name', label: 'Name' },
		{ id: 'year', label: 'Year' }
	];
	const by: Record<Sort, ((a: LibraryItem, b: LibraryItem) => number) | undefined> = {
		new: undefined,
		name: (a, b) => fold(a.title).localeCompare(fold(b.title)),
		year: (a, b) => (parseInt(b.years ?? '') || 0) - (parseInt(a.years ?? '') || 0)
	};
	let kind = $state('all');
	let sorting = $state(false);
	const cards = $derived.by(() => {
		const some = items?.filter((item) => kind === 'all' || item.kind === kind);
		const order = by[chosen.sort];
		return (order ? some?.toSorted(order) : some)?.map(itemCard);
	});
</script>

{#if items && !items.length}
	<PageState {...empty} state="empty" action={{ label: 'Explore', icon: 'compass', href: '/explore' }} />
{:else}
	<Tabs label="Kind" tabs={TABS} selected={kind} onselect={(id) => (kind = id)} />
	<Row {title} {cards} all eager={6} more={{ label: 'Sort', onclick: () => (sorting = true) }}>
		{#snippet empty()}
			<PageState title={kind === 'movie' ? 'No films here yet' : 'No series here yet'} state="empty" />
		{/snippet}
	</Row>
{/if}
{#if sorting}
	<Sheet title="Sort" onclose={() => (sorting = false)}>
		<Options label="Sort" quiet options={SORTS} selected={chosen.sort} onselect={(sort) => (chosen.sort = sort)} />
	</Sheet>
{/if}
