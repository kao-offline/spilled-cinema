<script lang="ts">
	import { onMount } from 'svelte';
	import { bytes } from '#lib/api/format.ts';
	import type { Session } from '#lib/api/types.ts';
	import { deviceFiles } from '#lib/offline/files.svelte.ts';
	import { attempt } from '#lib/app.svelte.ts';
	import { forgetButtons, infrared } from '#lib/remote/infrared.ts';
	import { hasKeys, keepKeys } from '#lib/remote/keys.ts';
	import { remoteSetup } from '#lib/remote/open.svelte.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import ListItem from '#lib/ui/ListItem.svelte';
	import Panel from '#lib/ui/Panel.svelte';
	import type { ViewReads } from './views.ts';

	let { session, reads }: { session: Session | undefined; reads: ViewReads } = $props();
	const size = $derived(deviceFiles.list.reduce((sum, file) => sum + file.received, 0));
	onMount(() => void deviceFiles.open());

	/** Whether a remote was set up here, and where it is kept. */
	let learned = $state({ infrared: false, keys: false });
	$effect(() => {
		// Also once the setup is over.
		if (!settings.tv || remoteSetup.open) return;
		void infrared().then((status) => (learned = { infrared: Boolean(status?.learned), keys: hasKeys() }));
	});
	const forget = () =>
		attempt(async () => {
			if (learned.infrared) await forgetButtons();
			keepKeys(null);
			learned = { infrared: false, keys: false };
		}, 'Remote forgotten', () => "The remote couldn't be forgotten");
</script>

<Panel title="Devices">
	<ListItem icon="tv" label="TV mode" note="Bigger, for a remote control" checked={settings.tv} onchange={(on) => settings.setTv(on)} />
	{#if settings.tv}
		<ListItem icon="settings" label="Set up a remote" note="Press each button once" onclick={() => (remoteSetup.open = true)} />
		{#if learned.infrared || learned.keys}
			<ListItem icon="rotate-ccw" label="Forget my remote" onclick={forget} />
		{/if}
	{/if}
	{#if session?.account}
		<ListItem icon="tv" label="Connect a TV" href="/connect" />
		<ListItem icon="smartphone" label="Remote control" href="/control" />
	{/if}
</Panel>
<Panel title="Storage">
	<ListItem icon="download" label="Downloads" value={size ? bytes(size) : undefined} href="/downloads" />
	<ListItem
		icon="hard-drive"
		label="Spilled Server"
		value={reads.status?.error ? 'Offline' : reads.status?.data ? 'Online' : ' '}
		href={session?.account?.role === 'owner' ? '/settings/server' : undefined}
	/>
</Panel>
