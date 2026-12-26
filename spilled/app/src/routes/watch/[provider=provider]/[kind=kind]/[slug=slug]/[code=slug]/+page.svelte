<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import {
		episodeLabel,
		flatEpisodes,
		nextEpisode,
		progressKey,
		titleHref,
		watchHref
	} from '#lib/api/format.ts';
	import { artwork } from '#lib/images.ts';
	import { warmPlay, progressEntry, sourceItem } from '#lib/player/item.ts';
	import Player from '#lib/player/Player.svelte';
	import Skin from '#lib/player/Skin.svelte';

	let { data } = $props();
	const title = $derived(data.title.data ?? data.saved);
	const entry = $derived(flatEpisodes(title).find((e) => e.episode.code === data.code));
	/** A film has no episodes, whatever its source calls it. */
	const part = $derived(data.ref.kind === 'series' ? entry : undefined);
	const id = $derived({ ...data.ref, tmdbId: title?.meta?.tmdbId });

	/** A reload lands here before the saved position is read. It isn't worth waiting long. */
	let waited = $state(false);
	onMount(() => {
		const timer = setTimeout(() => (waited = true), 1500);
		return () => clearTimeout(timer);
	});
	const item = $derived(
		data.vault.loaded || waited
			? sourceItem(data.ref, data.code, {
					title,
					progress: data.vault.progressFor(id, data.code),
					source: page.url.searchParams.get('source') ?? undefined
				})
			: undefined
	);
	const now = $derived({
		title: entry?.episode.title ?? title?.title ?? '',
		context: part && title ? `${title.title} · ${episodeLabel(part)}` : undefined,
		artwork: artwork(entry?.episode.still ?? title?.meta?.backdrop, 'still')?.src
	});

	const following = $derived(nextEpisode(title, data.code));
	const NEXT_SOON = 60;
	/** Enough to say that someone is watching it. */
	const BEGUN = 30;
	let kept = false;
	function save(t: number, d: number, settled: boolean) {
		// The vault knows the episodes of a series, so Up Next can offer the one after this.
		if (!kept && t > BEGUN && data.title.data?.kind === 'series') {
			kept = true;
			data.vault.add(data.title.data);
		}
		const { provider, kind, slug } = data.ref;
		const key = progressKey(provider, kind, slug, data.code);
		data.vault.record(key, progressEntry(data.ref, data.code, title, t, d));
		// Every few seconds it is kept here; the server hears about it now and then.
		if (settled || Date.now() - sentAt > 15_000) {
			sentAt = Date.now();
			void data.vault.flush();
		}
		if (following && d - t < NEXT_SOON) warmPlay(data.ref, following.episode.code);
	}
	let sentAt = 0;

	function next() {
		// One step back from any episode leads to the title.
		if (following) {
			void goto(watchHref(data.ref, following.episode.code), { replace: true, reset: false });
		}
	}
</script>

<svelte:head>
	<title>{[now.title, now.context].filter(Boolean).join(' · ') || 'Spilled Cinema'}</title>
</svelte:head>

<main>
	<Player {item} {now} onprogress={save} onnext={next} onback={() => goto(titleHref(data.ref), { replace: true })}>
		{#snippet controls(player)}
			<Skin
				{...player}
				title={title?.title ?? ''}
				line={part && [episodeLabel(part), part.episode.title].filter(Boolean).join(' · ')}
				next={following && {
					label: episodeLabel(following),
					title: following.episode.title ?? '',
					image: following.episode.still
				}}
			/>
		{/snippet}
	</Player>
</main>
