<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { watched } from '#lib/api/format.ts';
	import { fileItem } from '#lib/player/item.ts';
	import Player from '#lib/player/Player.svelte';
	import Skin from '#lib/player/Skin.svelte';

	let { data } = $props();
	const file = $derived(data.files.data?.find((f) => f.id === data.id));
	const key = $derived(`file:${data.id}`);
	const base = $derived(`/media/${encodeURIComponent(data.id)}`);

	let settled = $state(false);
	onMount(() => void data.files.ready.then(() => (settled = true)));
	const item = $derived.by(() => {
		if (!settled || !data.vault.loaded) return undefined;
		const progress = data.vault.progress[key];
		return fileItem(key, {
			url: base,
			label: 'Downloaded',
			captions: file?.captions ? `${base}/captions` : undefined,
			resume: progress && !watched(progress) ? progress.t : 0
		});
	});

	function save(t: number, d: number, now: boolean) {
		const entry = { kind: 'file' as const, code: 'file', title: file?.title, t, d, at: Date.now() };
		data.vault.record(key, entry);
		if (now) void data.vault.flush();
	}
</script>

<svelte:head><title>{file?.title ?? 'Video'} · Spilled Cinema</title></svelte:head>
<main>
	<Player {item} now={{ title: file?.title ?? '' }} onprogress={save} onnext={() => {}} onback={() => goto('/downloads')}>
		{#snippet controls(player)}<Skin {...player} title={file?.title ?? ''} />{/snippet}
	</Player>
</main>
