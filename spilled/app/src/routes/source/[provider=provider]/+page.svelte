<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { sourceFilterHref } from '#lib/source-filters.ts';
	import Switch from '#lib/ui/Switch.svelte';
	import { canPlay } from '#lib/api/format.ts';
	import { reads, tabCache } from '#lib/api/index.ts';
	import {
		ANIME_FILTERS,
		AUDIO_FILTERS,
		FeedPager,
		matches,
		matchesKind,
		KIND_FILTERS,
		type AnimeFilter,
		type AudioFilter,
		type KindFilter
	} from '#lib/feed.svelte.ts';
	import { feedStill, hitStill } from '#lib/ui/cards.ts';
	import Field from '#lib/ui/Field.svelte';
	import Form from '#lib/ui/Form.svelte';
	import More from '#lib/ui/More.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Problem from '#lib/ui/Problem.svelte';
	import Row from '#lib/ui/Row.svelte';
	import Tabs from '#lib/ui/Tabs.svelte';

	let { data } = $props();
	let audio = $state<AudioFilter>('all');
	let anime = $state<AnimeFilter>('all');
	let kind = $state<KindFilter>('all');
	let retrying = $state(false);
	const selection = $derived(data.selection);
	const chosenAudio = $derived(selection?.audio ?? audio);
	const chosenAnime = $derived(selection ? (selection.anime ? 'anime' : 'no-anime') : anime);
	const chosenKind = $derived(selection?.kind ?? kind);
	const viewTabs = $derived([
		{ id: 'new', label: chosenKind === 'movie' ? 'New films' : 'New episodes' },
		{ id: 'subtitled', label: 'Newly subtitled' },
		{ id: 'dubbed', label: 'Newly dubbed' }
	].map((tab) => ({ ...tab, href: sourceFilterHref(page.url, { view: tab.id }) })));
	const kindTabs = $derived([
		{ id: 'series', label: 'Series' }, { id: 'movie', label: 'Films' }
	].map((tab) => ({ ...tab, href: sourceFilterHref(page.url, { kind: tab.id }) })));

	const pager = $derived.by(() => {
		const { source, feed, first } = data;
		if (!feed || !first) return undefined;
		return new FeedPager(first, (page) => reads().feed(source.id, feed, page), `${source.id}/${feed}`);
	});
	const items = $derived(pager?.items ?? []);
	const playableItems = $derived(items.filter((item) => data.vault.canWatch(item) !== false));
	const shown = $derived(
		playableItems.filter((item) => matches(item, chosenAudio, chosenAnime, chosenKind))
	);
	// Not every source says these things about its titles.
	const knowsAudio = $derived(playableItems.some((item) => item.audio?.length));
	const knowsAnime = $derived(playableItems.some((item) => item.anime));
	const filtersActive = $derived(selection ? selection.view !== 'new' || selection.anime : kind !== 'all' || audio !== 'all' || anime !== 'all');
	const waits = $derived(
		pager?.last.error && !pager.last.data ? 'Try again' : pager?.dry(shown.length) ? 'Look further' : undefined
	);
	function more() {
		if (!pager) return;
		if (pager.last.error && !pager.last.data) return void tabCache().refresh(pager.last);
		if (waits) pager.goOn(shown.length);
		pager.more();
	}

	const base = $derived(selection ? sourceFilterHref(page.url, { q: '' }) : `/source/${data.source.id}?feed=${data.feed ?? ''}`);
	const tabs = $derived(
		data.feeds.map(({ id, title }) => ({ id, label: title, href: `/source/${data.source.id}?feed=${id}` }))
	);
	const options = (filters: readonly { id: string; title: string }[]) =>
		filters.map(({ id, title }) => ({ id, label: title }));
	const hits = $derived(
		data.results?.data?.filter(
			(hit) =>
				canPlay(hit) &&
				data.vault.canWatch(hit) !== false &&
				matchesKind(hit, chosenKind)
		)
	);

	$effect(() => {
		if (!data.sourcePending) return;
		const pending = data.providers?.loading ? data.providers : data.session.loading ? data.session : undefined;
		if (!pending) return;
		let active = true;
		void pending.ready.then(() => {
			if (active) void invalidateAll();
		});
		return () => {
			active = false;
		};
	});

	async function retrySource(): Promise<void> {
		retrying = true;
		try {
			if (data.providers) await tabCache().refresh(data.providers, { persist: true });
			else await tabCache().refresh(data.session, { persist: true });
			await invalidateAll();
		} finally {
			retrying = false;
		}
	}

	function search(values: FormData) {
		const q = String(values.get('q') ?? '').trim();
		const url = new URL(base, page.url.href);
		if (q) url.searchParams.set('q', q);
		return goto(url.pathname + url.search, { reset: false });
	}
</script>

{#snippet sourceKind()}<Tabs label="Series or films" tabs={kindTabs} selected={chosenKind} />{/snippet}
<Page title={data.source.label} subbar={selection && data.source.id === 'bombuj' ? sourceKind : undefined}>
	{#if data.sourcePending || data.sourceError}
		<PageState
			alert={Boolean(data.sourceError)}
			title={data.sourcePending ? 'Connecting to this source' : 'This source did not load'}
			text={data.sourceError ?? 'Waiting for the server to respond.'}
			state={data.sourcePending ? 'loading' : 'error'}
			action={data.sourceError ? { label: 'Try again', icon: 'refresh-cw', onclick: retrySource, busy: retrying } : undefined}
		/>
	{:else}
		{#if selection && !data.results}
			<div class="provider-filters">
				<Tabs label="Updates" tabs={viewTabs} selected={selection.view} compact />
				<button class="anime-toggle" role="switch" aria-label="Anime" aria-checked={selection.anime}
					onclick={() => goto(sourceFilterHref(page.url, { anime: selection.anime ? 'no' : 'yes' }), { reset: false })}>
					<span class="type-tab">Anime</span>
						<span class="type-small text-muted">{selection.anime ? 'Yes' : 'No'}</span>
						<Switch on={selection.anime} />
				</button>
			</div>
		{:else if !selection && tabs.length > 1}<Tabs label="Feeds" {tabs} selected={data.q ? undefined : data.feed} />{/if}
		{#if data.results}
			{#if !selection}<div class="filters">
				<div class="filter">
					<span class="type-small text-soft">Type</span>
					<Tabs label="Type" tabs={options(KIND_FILTERS)} selected={kind} onselect={(id) => (kind = id as KindFilter)} />
				</div>
			</div>{/if}
			<Problem query={data.results} title="The search didn't work" />
			{#if hits?.length === 0}
				<PageState
					title={`No playable titles match “${data.q}”`}
					text={kind === 'all' ? 'Try the original name, or fewer words.' : 'Try All films and series.'}
					state="empty"
					action={{ label: 'Show everything', href: base }}
				/>
			{:else if hits || !data.results.error}
				<Row title={`“${data.q}”`} kind="still" all eager={6} cards={hits?.map(hitStill)} />
			{/if}
		{:else if pager && data.first}
			{#if !selection}<div class="filters">
				<div class="filter">
					<span class="type-small text-soft">Type</span>
					<Tabs label="Type" tabs={options(KIND_FILTERS)} selected={kind} onselect={(id) => (kind = id as KindFilter)} />
				</div>
				{#if knowsAudio}
					<div class="filter">
						<span class="type-small text-soft">Audio</span>
						<Tabs label="Audio" tabs={options(AUDIO_FILTERS)} selected={audio} onselect={(id) => (audio = id as AudioFilter)} />
					</div>
				{/if}
				{#if knowsAnime}
					<div class="filter">
						<span class="type-small text-soft">Anime</span>
						<Tabs label="Anime" tabs={options(ANIME_FILTERS)} selected={anime} onselect={(id) => (anime = id as AnimeFilter)} />
					</div>
				{/if}
			</div>{/if}
			<Problem query={data.first} />
			{#if data.first.data || !data.first.error}
				<Row title={selection ? viewTabs.find(({ id }) => id === selection.view)!.label : 'Browse'} all eager={6} kind="still" cards={data.first.data && shown.map(feedStill)}>
					{#snippet empty()}
						<PageState
							title={filtersActive ? 'No titles match these filters' : 'Nothing here right now'}
							text={filtersActive ? 'Try changing the filters above.' : undefined}
							state="empty"
						/>
					{/snippet}
				</Row>
			{/if}
			{#if data.first.data && (pager.next !== null || pager.last.data === undefined)}
				<More onmore={more} loading={pager.loading} {waits} />
			{/if}
		{:else}
			<Form flat submit="Search" onsubmit={search}>
				<Field flat label={`Search in ${data.source.label}`} icon="search" type="search" name="q" value={data.q} />
			</Form>
		{/if}
	{/if}
</Page>

<style>
	.provider-filters {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-m);
		padding-bottom: var(--space-l);
		border-bottom: 1px solid var(--divider);
	}
	.anime-toggle {
		display: flex;
		align-items: center;
		gap: var(--space-s);
		min-height: var(--tabs-height);
		padding-inline: var(--space-m);
		border-radius: var(--pill);
		background: var(--hover);
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: var(--space-m) var(--space-l);
		margin-top: calc(-1 * var(--space-s));
	}
	.filter {
		display: grid;
		gap: var(--space-2xs);
	}
	.filter > span {
		padding-inline: var(--space-s);
	}
</style>
