<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { watched } from '#lib/api/format.ts';
	import { deviceFiles } from '#lib/offline/files.svelte.ts';
	import { fileItem } from '#lib/player/item.ts';
	import type { Item } from '#lib/player/engine.ts';
	import Player from '#lib/player/Player.svelte';
	import Skin from '#lib/player/Skin.svelte';

	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';

	let { data } = $props();
	let item = $state.raw<Item>();
	let problem = $state('');
	const file = $derived(deviceFiles.list.find((f) => f.name === data.name));
	// The same video from the server and from here share one position.
	const key = $derived(`file:${file?.fileId ?? `device:${data.name}`}`);

	onMount(() => {
		let urls: { video: string; captions?: string } | undefined;
		let gone = false;
		const release = () => {
			if (urls) URL.revokeObjectURL(urls.video);
			if (urls?.captions) URL.revokeObjectURL(urls.captions);
		};
		void (async () => {
			try {
				await deviceFiles.open();
				urls = await deviceFiles.url(data.name);
				if (gone) return release();
				const progress = data.vault.progress[key];
				item = fileItem(key, {
					url: urls.video,
					label: 'This device',
					captions: urls.captions,
					resume: progress && !watched(progress) ? progress.t : 0
				});
			} catch (cause) {
				problem = (cause as Error).message;
			}
		})();
		return () => {
			gone = true;
			release();
		};
	});

	function save(t: number, d: number, now: boolean) {
		const entry = { kind: 'file' as const, code: 'file', title: file?.title, t, d, at: Date.now() };
		data.vault.record(key, entry);
		if (now) void data.vault.flush();
	}
</script>

<svelte:head><title>{file?.title ?? 'Video'} · Spilled Cinema</title></svelte:head>
{#if problem}
	<Page title="This video won't play" kind="narrow">
		<PageState alert title={problem} action={{ label: 'Downloads', icon: 'download', href: '/downloads' }} />
	</Page>
{:else}
<main>
	<Player {item} now={{ title: file?.title ?? '' }} onprogress={save} onnext={() => {}} onback={() => goto('/downloads')}>
		{#snippet controls(player)}<Skin {...player} title={file?.title ?? ''} />{/snippet}
	</Player>
</main>
{/if}
