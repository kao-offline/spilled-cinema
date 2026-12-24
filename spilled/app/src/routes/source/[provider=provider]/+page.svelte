<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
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
	import Button from '#lib/ui/Button.svelte';
	import Buttons from '#lib/ui/Buttons.svelte';
	import { feedCard, hitCard } from '#lib/ui/cards.ts';
	import Field from '#lib/ui/Field.svelte';
	import Form from '#lib/ui/Form.svelte';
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

	const pager = $derived.by(() => {
		const { source, feed, first } = data;
		if (!feed || !first) return undefined;
		return new FeedPager(first, (page) => reads().feed(source.id, feed, page));
	});
	const items = $derived(pager?.items ?? []);
	const playableItems = $derived(items.filter((item) => data.vault.canWatch(item) !== false));
	const shown = $derived(
		playableItems.filter((item) => matches(item, audio, anime, kind))
	);
	// Not every source says these things about its titles.
	const knowsAudio = $derived(playableItems.some((item) => item.audio?.length));
	const knowsAnime = $derived(playableItems.some((item) => item.anime));
	const filtersActive = $derived(kind !== 'all' || audio !== 'all' || anime !== 'all');
	$effect(() => {
		if (pager?.wantsMore(shown.length)) pager.more();
	});

	const base = $derived(`/source/${data.source.id}?feed=${data.feed ?? ''}`);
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
				matchesKind(hit, kind)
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
		return goto(q ? `${base}&q=${encodeURIComponent(q)}` : base, { reset: false });
	}
</script>

<Page title={data.source.label}>
	{#if data.sourcePending || data.sourceError}
		<PageState
			alert={Boolean(data.sourceError)}
			title={data.sourcePending ? 'Connecting to this source' : 'This source did not load'}
			text={data.sourceError ?? 'Waiting for the server to respond.'}
			state={data.sourcePending ? 'loading' : 'error'}
			action={data.sourceError ? { label: 'Try again', icon: 'refresh-cw', onclick: retrySource, busy: retrying } : undefined}
		/>
	{:else}
		{#if tabs.length > 1}<Tabs label="Feeds" {tabs} selected={data.q ? undefined : data.feed} />{/if}
		{#if data.results}
			<div class="filters">
				<div class="filter">
					<span class="type-small text-soft">Type</span>
					<Tabs label="Type" tabs={options(KIND_FILTERS)} selected={kind} onselect={(id) => (kind = id as KindFilter)} />
				</div>
			</div>
			<Problem query={data.results} title="The search didn't work" />
			{#if hits?.length === 0}
				<PageState
					title={`No playable titles match “${data.q}”`}
					text={kind === 'all' ? 'Try the original name, or fewer words.' : 'Try All films and series.'}
					state="empty"
					action={{ label: 'Show everything', href: base }}
				/>
			{:else if hits || !data.results.error}
				<Row title={`“${data.q}”`} all eager={6} cards={hits?.map((hit) => hitCard(hit, data.providers?.data))} />
			{/if}
		{:else if pager && data.first}
			<div class="filters">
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
			</div>
			<Problem query={data.first} />
			{#if data.first.data || !data.first.error}
				<Row title="Browse" all eager={6} cards={data.first.data && shown.map(feedCard)}>
					{#snippet empty()}
						<PageState
							title={filtersActive ? 'No titles match these filters' : 'Nothing here right now'}
							text={filtersActive ? 'Try changing the filters above.' : undefined}
							state="empty"
						/>
					{/snippet}
				</Row>
			{/if}
			{#if pager.next !== null}
				<Buttons><Button flat onclick={() => pager.more()} busy={pager.loading}>Show more</Button></Buttons>
			{/if}
		{:else}
			<Form flat submit="Search" onsubmit={search}>
				<Field flat label={`Search in ${data.source.label}`} icon="search" type="search" name="q" value={data.q} />
			</Form>
		{/if}
	{/if}
</Page>

<style>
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
