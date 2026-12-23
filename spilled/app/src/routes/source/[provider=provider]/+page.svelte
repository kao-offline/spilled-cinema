<script lang="ts">
	import { goto } from '$app/navigation';
	import { reads } from '#lib/api/index.ts';
	import {
		ANIME_FILTERS,
		AUDIO_FILTERS,
		FeedPager,
		matches,
		type AnimeFilter,
		type AudioFilter
	} from '#lib/feed.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import Buttons from '#lib/ui/Buttons.svelte';
	import { feedCard, hitCard } from '#lib/ui/cards.ts';
	import Field from '#lib/ui/Field.svelte';
	import Form from '#lib/ui/Form.svelte';
	import Options from '#lib/ui/Options.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Problem from '#lib/ui/Problem.svelte';
	import Row from '#lib/ui/Row.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Tabs from '#lib/ui/Tabs.svelte';

	let { data } = $props();
	let audio = $state<AudioFilter>('all');
	let anime = $state<AnimeFilter>('all');
	let filtering = $state(false);

	const pager = $derived.by(() => {
		const { source, feed, first } = data;
		if (!feed || !first) return undefined;
		return new FeedPager(first, (page) => reads().feed(source.id, feed, page));
	});
	const items = $derived(pager?.items ?? []);
	const shown = $derived(items.filter((item) => matches(item, audio, anime)));
	// Not every source says these things about its titles.
	const knowsAudio = $derived(items.some((item) => item.audio?.length));
	const knowsAnime = $derived(items.some((item) => item.anime));
	$effect(() => {
		if (pager?.wantsMore(shown.length)) pager.more();
	});

	const base = $derived(`/source/${data.source.id}?feed=${data.feed ?? ''}`);
	const tabs = $derived(
		data.feeds.map(({ id, title }) => ({ id, label: title, href: `/source/${data.source.id}?feed=${id}` }))
	);
	const options = (filters: readonly { id: string; title: string }[]) =>
		filters.map(({ id, title }) => ({ id, label: title }));
	const more = { label: 'Filter', onclick: () => (filtering = true) };

	function search(values: FormData) {
		const q = String(values.get('q') ?? '').trim();
		filtering = false;
		return goto(q ? `${base}&q=${encodeURIComponent(q)}` : base, { reset: false });
	}
</script>

<Page title={data.source.label}>
	{#if tabs.length > 1}<Tabs label="Feeds" {tabs} selected={data.q ? undefined : data.feed} />{/if}
	{#if data.results}
		{const hits = $derived(data.results.data)}
		<Problem query={data.results} title="The search didn't work" />
		{#if hits?.length === 0}
			<PageState
				title={`Nothing matches “${data.q}”`}
				state="empty"
				action={{ label: 'Show everything', href: base }}
			/>
		{:else if hits || !data.results.error}
			<Row title={`“${data.q}”`} all {more} eager={6} cards={hits?.map((hit) => hitCard(hit, data.providers?.data))} />
		{/if}
	{:else if pager && data.first}
		<Problem query={data.first} />
		{#if data.first.data || !data.first.error}
			<Row title="Browse" all {more} eager={6} cards={data.first.data && shown.map(feedCard)}>
				{#snippet empty()}
					<PageState title="Nothing here right now" state="empty" />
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
</Page>

{#if filtering}
	<Sheet title="Filter" onclose={() => (filtering = false)}>
		<Form kind="glass" flat submit="Search" onsubmit={search}>
			<Field flat label={`Search in ${data.source.label}`} icon="search" type="search" name="q" value={data.q} enterkeyhint="search" />
		</Form>
		{#if knowsAudio}
			<Options label="Audio" options={options(AUDIO_FILTERS)} selected={audio} onselect={(id) => (audio = id as AudioFilter)} />
		{/if}
		{#if knowsAnime}
			<Options label="Anime" options={options(ANIME_FILTERS)} selected={anime} onselect={(id) => (anime = id as AnimeFilter)} />
		{/if}
	</Sheet>
{/if}
