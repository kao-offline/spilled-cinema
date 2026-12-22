<script lang="ts">
	import { goto } from '$app/navigation';
	import { providerName } from '#lib/api/format.ts';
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
		const { provider, feed, first } = data;
		return new FeedPager(first, (page) => reads().feed(provider, feed, page));
	});
	const shown = $derived(pager.items.filter((item) => matches(item, audio, anime)));
	$effect(() => {
		if (pager.wantsMore(shown.length)) pager.more();
	});

	const base = $derived(`/source/${data.provider}?feed=${data.feed}`);
	let timer: ReturnType<typeof setTimeout>;
	function search(event: Event) {
		const q = (event.currentTarget as HTMLInputElement).value.trim();
		clearTimeout(timer);
		timer = setTimeout(() => {
			void goto(q ? `${base}&q=${encodeURIComponent(q)}` : base, { replace: true, reset: false });
		}, 250);
	}
</script>

<svelte:head><title>{providerName(data.provider)} · Spilled Cinema</title></svelte:head>
<main>
	<h1>{providerName(data.provider)}</h1>
	<form action={`/source/${data.provider}`}>
		<input type="hidden" name="feed" value={data.feed} />
		<label>Search here <input type="search" name="q" value={data.q} oninput={search} /></label>
	</form>
	{#if data.results}
		<QueryState query={data.results} />
		{#if data.results.data?.length === 0}<p>Nothing matches “{data.q}”.</p>{/if}
		<Cards cards={(data.results.data ?? []).map(hitCard)} eager={6} />
	{:else}
		<nav aria-label="Feeds">
			{#each data.feeds as feed (feed.id)}
				<a
					href={`/source/${data.provider}?feed=${feed.id}`}
					aria-current={feed.id === data.feed ? 'page' : undefined}>{feed.title}</a
				>
			{/each}
		</nav>
		<fieldset>
			<legend>Audio</legend>
			{#each AUDIO_FILTERS as filter (filter.id)}
				<label><input type="radio" name="audio" value={filter.id} bind:group={audio} />{filter.title}</label>
			{/each}
		</fieldset>
		<fieldset>
			<legend>Anime</legend>
			{#each ANIME_FILTERS as filter (filter.id)}
				<label><input type="radio" name="anime" value={filter.id} bind:group={anime} />{filter.title}</label>
			{/each}
		</fieldset>
		<QueryState query={data.first} />
		<Cards cards={shown.map(feedCard)} eager={6} />
		{#if pager.next !== null}
			<button type="button" onclick={() => pager.more()} disabled={pager.loading}>Show more</button>
		{/if}
	{/if}
</main>
