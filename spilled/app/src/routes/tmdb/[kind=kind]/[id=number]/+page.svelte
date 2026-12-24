<script lang="ts">
	import { goto } from '$app/navigation';
	import { placesToWatch, titleHref } from '#lib/api/format.ts';
	import { reads } from '#lib/api/index.ts';
	import Hero from '#lib/ui/Hero.svelte';
	import NoSources from '#lib/ui/NoSources.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Problem from '#lib/ui/Problem.svelte';

	let { data } = $props();
	const found = $derived(data.match.data);
	const item = $derived(found?.item);

	// One of our sources has it: go to its page there. Back skips this stop.
	$effect(() => {
		const first = found?.matches[0];
		if (!first) return;
		reads().title(first);
		void goto(titleHref(first), { replace: true });
	});
</script>

{#if data.match.error && !found}
	<Page title="Title" quiet><Problem query={data.match} title="This title didn't load" /></Page>
{:else}
	<Page title={item?.title ?? 'Looking for it'} kind="title" art={item?.backdrop}>
		{#snippet hero()}
			<Hero
				title={item?.title ?? 'One moment…'}
				rating={item?.rating}
				meta={item ? [item.year, item.kind === 'movie' ? 'Film' : 'Series'] : ['Looking for it on your sources']}
				text={item?.overview ?? ''}
			/>
		{/snippet}
		<NoSources providers={data.providers} />
		{#if found && !found.matches.length && (!data.providers?.data || placesToWatch(data.providers.data).length)}
			<PageState
				title="Not on this server"
				text="There is nothing to play for this title here right now."
				state="not-playable"
				action={{ label: 'See what is here', icon: 'compass', href: '/explore' }}
			/>
		{/if}
	</Page>
{/if}
