<script lang="ts">
	import { watched } from '#lib/api/format.ts';
	import { left, progressCard } from '#lib/ui/cards.ts';
	import List from '#lib/ui/List.svelte';
	import MediaItem from '#lib/ui/MediaItem.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';

	let { data } = $props();
	const { vault } = $derived(data);
	const KEEP = 100;
	const all = $derived(
		Object.entries(vault.progress)
			.filter(([, p]) => p.t > 0)
			.sort(([, a], [, b]) => b.at - a.at)
			.slice(0, KEEP)
	);
</script>

<Page title="Watch history">
	{#if vault.loaded && !all.length}
		<PageState
			title="Nothing watched yet"
			text="Films and episodes you watch show here, the newest first."
			state="empty"
			action={{ label: 'Explore', icon: 'compass', href: '/explore' }}
		/>
	{:else}
		<List waiting={!vault.loaded}>
			{#each all as [key, p] (key)}
				{const card = $derived(progressCard(p))}
				<MediaItem
					size="file"
					title={card.title}
					image={card.image}
					href={card.href}
					note={[p.label, watched(p) ? 'Watched' : left(p)].filter(Boolean).join(' · ')}
					more={p.episode ?? undefined}
					watched={card.progress}
				/>
			{/each}
		</List>
	{/if}
</Page>
