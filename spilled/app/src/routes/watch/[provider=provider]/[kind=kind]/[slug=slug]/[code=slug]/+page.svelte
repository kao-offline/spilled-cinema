<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import {
		canPlay,
		episodeLabel,
		flatEpisodes,
		nextEpisode,
		progressKey,
		titleHref,
		watchHref
	} from '#lib/api/format.ts';
	import { download } from '#lib/downloads.svelte.ts';
	import { artwork } from '#lib/images.ts';
	import { warmPlay, progressEntry, sourceItem } from '#lib/player/item.ts';
	import PlainControls from '#lib/player/PlainControls.svelte';
	import Player from '#lib/player/Player.svelte';

	let { data } = $props();
	const title = $derived(data.title.data ?? data.saved);
	const entry = $derived(flatEpisodes(title).find((e) => e.episode.code === data.code));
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
					progress: data.vault.progressFor(id, data.code)
				})
			: undefined
	);
	const now = $derived({
		title: entry?.episode.title ?? title?.title ?? '',
		context: entry && title ? `${title.title} · ${episodeLabel(entry)}` : undefined,
		artwork: artwork(entry?.episode.still ?? title?.meta?.backdrop, 'still')?.src
	});

	const NEXT_SOON = 60;
	function save(t: number, d: number, settled: boolean) {
		const { provider, kind, slug } = data.ref;
		const key = progressKey(provider, kind, slug, data.code);
		data.vault.record(key, progressEntry(data.ref, data.code, title, t, d));
		// Every few seconds it is kept here; the server hears about it now and then.
		if (settled || Date.now() - sentAt > 15_000) {
			sentAt = Date.now();
			void data.vault.flush();
		}
		const next = nextEpisode(title, data.code);
		if (next && d - t < NEXT_SOON) warmPlay(data.ref, next.episode.code);
	}
	let sentAt = 0;

	function next() {
		const following = nextEpisode(title, data.code);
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
		{#snippet controls(player)}<PlainControls {...player} />{/snippet}
	</Player>
	<h1>{now.title}</h1>
	<p>{now.context ?? ''}</p>
	{#if canPlay(title) && canPlay(entry?.episode)}
		<button
			type="button"
			onclick={() =>
				download(data.ref, data.code, [title?.title, entry && episodeLabel(entry)].filter(Boolean).join(' '))}
			>Download</button
		>
	{/if}
	{#if title?.kind === 'series'}
		<ol>
			{#each flatEpisodes(title).filter((e) => canPlay(e.episode)) as e (e.episode.code)}
				<li>
					<a
						href={watchHref(data.ref, e.episode.code)}
						data-sveltekit-replacestate
						aria-current={e.episode.code === data.code ? 'page' : undefined}
						>{episodeLabel(e)} {e.episode.title ?? ''}</a
					>
				</li>
			{/each}
		</ol>
	{/if}
</main>
