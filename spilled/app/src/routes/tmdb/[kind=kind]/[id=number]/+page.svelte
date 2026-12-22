<script lang="ts">
	import { goto } from '$app/navigation';
	import { titleHref } from '#lib/api/format.ts';
	import { reads } from '#lib/api/index.ts';
	import Picture from '#lib/ui/Picture.svelte';
	import NoSources from '#lib/ui/NoSources.svelte';
	import QueryState from '#lib/ui/QueryState.svelte';

	let { data } = $props();
	const found = $derived(data.match.data);

	// One of our sources has it: go to its page there. Back skips this stop.
	$effect(() => {
		const first = found?.matches[0];
		if (!first) return;
		reads().title(first);
		void goto(titleHref(first), { replace: true });
	});
</script>

<svelte:head><title>{found ? `${found.item.title} · ` : ''}Spilled Cinema</title></svelte:head>
<main>
	{#if found}
		<h1>{found.item.title}</h1>
		<Picture url={found.item.backdrop} role="hero" sizes="100vw" width={1280} height={720} priority />
		<p>{found.item.overview ?? ''}</p>
		<NoSources providers={data.providers} />
		{#if !found.matches.length && data.providers?.data?.length !== 0}
			<p data-state="no-source">None of this server's sources has this title right now.</p>
		{/if}
	{:else}
		<h1>Looking for it on your sources…</h1>
		<QueryState query={data.match} />
	{/if}
</main>
