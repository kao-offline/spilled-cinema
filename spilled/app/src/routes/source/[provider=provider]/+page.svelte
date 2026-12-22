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
	import Cards from '#lib/ui/Cards.svelte';
	import { feedCard, hitCard } from '#lib/ui/cards.ts';
	import QueryState from '#lib/ui/QueryState.svelte';

	let { data } = $props();
	let audio = $state<AudioFilter>('all');
	let anime = $state<AnimeFilter>('all');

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
	let timer: ReturnType<typeof setTimeout>;
	function search(event: Event) {
		const q = (event.currentTarget as HTMLInputElement).value.trim();
		clearTimeout(timer);
		timer = setTimeout(() => {
			void goto(q ? `${base}&q=${encodeURIComponent(q)}` : base, { replace: true, reset: false });
		}, 250);
	}
</script>

<svelte:head><title>{data.source.label} · Spilled Cinema</title></svelte:head>
<main>
	<h1>{data.source.label}</h1>
	<form action={`/source/${data.source.id}`}>
		<input type="hidden" name="feed" value={data.feed ?? ''} />
		<label>Search here <input type="search" name="q" value={data.q} oninput={search} /></label>
	</form>
	{#if data.results}
		<QueryState query={data.results} />
		{#if data.results.data?.length === 0}<p>Nothing matches “{data.q}”.</p>{/if}
		<Cards cards={(data.results.data ?? []).map((hit) => hitCard(hit, data.providers?.data))} eager={6} />
	{:else if pager && data.first}
		<nav aria-label="Feeds">
			{#each data.feeds as feed (feed.id)}
				<a
					href={`/source/${data.source.id}?feed=${feed.id}`}
					aria-current={feed.id === data.feed ? 'page' : undefined}>{feed.title}</a
				>
			{/each}
		</nav>
		{#if knowsAudio}<fieldset>
			<legend>Audio</legend>
			{#each AUDIO_FILTERS as filter (filter.id)}
				<label><input type="radio" name="audio" value={filter.id} bind:group={audio} />{filter.title}</label>
			{/each}
		</fieldset>{/if}
		{#if knowsAnime}<fieldset>
			<legend>Anime</legend>
			{#each ANIME_FILTERS as filter (filter.id)}
				<label><input type="radio" name="anime" value={filter.id} bind:group={anime} />{filter.title}</label>
			{/each}
		</fieldset>{/if}
		<QueryState query={data.first} />
		<Cards cards={shown.map(feedCard)} eager={6} />
		{#if pager.next !== null}
			<button type="button" onclick={() => pager.more()} disabled={pager.loading}>Show more</button>
		{/if}
	{/if}
</main>
