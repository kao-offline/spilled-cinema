<script lang="ts">
	import { onMount } from 'svelte';
	import { bytes } from '#lib/api/format.ts';
	import type { Session } from '#lib/api/types.ts';
	import { deviceFiles } from '#lib/offline/files.svelte.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import ListItem from '#lib/ui/ListItem.svelte';
	import Panel from '#lib/ui/Panel.svelte';
	import type { ViewReads } from './views.ts';

	let { session, reads }: { session: Session | undefined; reads: ViewReads } = $props();
	const size = $derived(deviceFiles.list.reduce((sum, file) => sum + file.received, 0));
	onMount(() => void deviceFiles.open());
</script>

<Panel title="Devices">
	<ListItem icon="tv" label="TV mode" note="Bigger, for a remote control" checked={settings.tv} onchange={(on) => settings.setTv(on)} />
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
