<script lang="ts">
	import { itemHref } from '#lib/api/format.ts';
	import Cards from '#lib/ui/Cards.svelte';
	import { feedCard, progressCard, tmdbCard } from '#lib/ui/cards.ts';
	import NoSources from '#lib/ui/NoSources.svelte';
	import Picture from '#lib/ui/Picture.svelte';
	import PreloadPicture from '#lib/ui/PreloadPicture.svelte';
	import QueryState from '#lib/ui/QueryState.svelte';

	let { data } = $props();
	const HERO_SIZES = '100vw';

	// The newest saved title, or something popular for a new visitor.
	const hero = $derived.by(() => {
		const saved = data.vault.list.find((i) => i.provider && (i.backdrop || i.poster));
		if (saved) {
			return { title: saved.title, href: itemHref(saved), image: saved.backdrop ?? saved.poster };
		}
		const popular = data.discover.data?.rails[0]?.items.find((i) => i.backdrop);
		return (
			popular && {
				title: popular.title,
				href: `/tmdb/${popular.kind}/${popular.tmdbId}`,
				image: popular.backdrop
			}
		);
	});
</script>

<svelte:head><title>Spilled Cinema</title></svelte:head>
<PreloadPicture url={hero?.image} role="hero" sizes={HERO_SIZES} />

<main>
	<h1>Spilled Cinema</h1>
	{#if hero}
		<section aria-label="Featured">
			<a href={hero.href}>
				<Picture url={hero.image} role="hero" sizes={HERO_SIZES} width={1280} height={720} priority />
				<strong>{hero.title}</strong>
			</a>
		</section>
	{/if}

	{#if data.vault.upNext.length}
		<section>
			<h2>Up next for you</h2>
			<Cards cards={data.vault.upNext.map(progressCard)} role="still" />
		</section>
	{/if}

	<NoSources providers={data.providers} />
	<QueryState query={data.feeds} />
	{#each data.feeds.data ?? [] as feed (feed.id)}
		<section>
			<h2>{feed.title}</h2>
			<Cards cards={feed.items.map(feedCard)} role={feed.wide ? 'still' : 'poster'} />
		</section>
	{/each}

	{#each data.discover.data?.rails ?? [] as rail (rail.id)}
		<section>
			<h2>{rail.title}</h2>
			<Cards cards={rail.items.map(tmdbCard)} />
		</section>
	{/each}
</main>
