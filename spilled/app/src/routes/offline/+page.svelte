<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { fraction, watched } from '#lib/api/format.ts';
	import { tabCache } from '#lib/api/index.ts';
	import { notices } from '#lib/app.svelte.ts';
	import { deviceFiles } from '#lib/offline/files.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import Buttons from '#lib/ui/Buttons.svelte';
	import { left } from '#lib/ui/cards.ts';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Row from '#lib/ui/Row.svelte';

	let { data } = $props();
	onMount(() => void deviceFiles.open());
	const all = $derived(
		deviceFiles.list
			.filter((file) => file.state === 'done')
			.map((file) => {
				const progress = data.vault.progress[`file:${file.fileId ?? `device:${file.name}`}`];
				const known = data.vault.list.find((item) => file.title.startsWith(item.title));
				const begun = progress && !watched(progress);
				const card = {
					id: file.name,
					href: `/device/${encodeURIComponent(file.name)}`,
					title: file.title,
					note: begun ? left(progress) : undefined,
					progress: fraction(progress)
				};
				return { begun, wide: { ...card, image: known?.backdrop }, high: { ...card, image: known?.poster } };
			})
	);
	const begun = $derived(all.filter((file) => file.begun));

	let busy = $state(false);
	async function reconnect() {
		busy = true;
		await tabCache().refresh(data.session, { persist: true });
		busy = false;
		if (data.session.error?.status === 0) return notices.show('Still no connection to the server.');
		data.vault.retryNow();
		void data.vault.refresh();
		await goto('/', { refreshAll: true });
	}
</script>

<Page title="Offline" note={all.length ? 'Your saved downloads are ready to play.' : 'There is no connection to the server.'}>
	{#if begun.length}<Row title="Resume offline" kind="up-next" cards={begun.map((file) => file.wide)} />{/if}
	{#if deviceFiles.loaded && !all.length}
		<PageState
			title="Nothing is saved on this device"
			text="Films and episodes you save to this device play without a connection."
			state="empty"
		/>
	{:else}
		<Row title="On this device" all cards={deviceFiles.loaded ? all.map((file) => file.high) : undefined} />
	{/if}
	<Buttons><Button kind="primary" size="main" {busy} onclick={reconnect}>Reconnect</Button></Buttons>
</Page>
