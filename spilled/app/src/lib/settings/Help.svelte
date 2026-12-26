<script lang="ts">
	import type { Status } from '#lib/api/types.ts';
	import Section from '#lib/ui/Section.svelte';

	let { status }: { status?: Status | undefined } = $props();
</script>

<Section title="A video won't play">
	<p>Open the playback settings in the player and choose another source, or pick Auto to let the server look again.</p>
</Section>
<Section title="Watching on a TV">
	<p>Open Spilled in the TV's browser. It gets bigger by itself. If it doesn't, turn on TV mode in Settings.</p>
	<p>Your phone can be the remote: open Account and choose Phone remote.</p>
</Section>
<Section title="Install the app">
	<p>On an iPhone or iPad, open the Share menu and choose Add to Home Screen.</p>
	<p>On Android and on computers, choose Install in the browser's menu.</p>
</Section>
<Section title="Signing in to a private server">
	<p>Type your username, a dot and the name of the server.</p>
</Section>
{#if status}<p class="type-small text-soft">Spilled Server, version {status.version}</p>{/if}
