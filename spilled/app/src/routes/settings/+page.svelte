<script lang="ts">
	import { onMount } from 'svelte';
	import { bytes } from '#lib/api/format.ts';
	import { deviceFiles } from '#lib/offline/files.svelte.ts';
	import { getPref, setPref } from '#lib/prefs.ts';
	import { settings, type GlassChoice } from '#lib/settings.svelte.ts';
	import Choice from '#lib/ui/Choice.svelte';
	import ListItem from '#lib/ui/ListItem.svelte';
	import Page from '#lib/ui/Page.svelte';
	import Panel from '#lib/ui/Panel.svelte';

	let { data } = $props();
	const session = $derived(data.session.data);
	const owner = $derived(session?.account?.role === 'owner');
	const size = $derived(deviceFiles.list.reduce((sum, file) => sum + file.received, 0));

	const SUBTITLES = [
		{ id: 'auto', label: 'Auto' },
		{ id: 'off', label: 'Off' },
		{ id: 'cs', label: 'Czech' },
		{ id: 'en', label: 'English' },
		{ id: 'sk', label: 'Slovak' }
	];
	const GLASS: { id: GlassChoice; label: string; note: string }[] = [
		{ id: 'auto', label: 'Auto', note: 'As much as this device does smoothly' },
		{ id: 'full', label: 'Full', note: 'Bends what is behind it' },
		{ id: 'simple', label: 'Simple', note: 'Only blurs what is behind it' },
		{ id: 'solid', label: 'Solid', note: 'Nothing shows through' }
	];
	/** The language chosen last in the player. A title without it plays in its original one. */
	let last = $state(false);
	let subtitles = $state('auto');
	onMount(() => {
		last = getPref('spilled-lang') !== null;
		subtitles = getPref('spilled-subs') === 'off' ? 'off' : (getPref('spilled-subs-lang') ?? 'auto');
		void deviceFiles.open();
	});
	function chooseAudio(id: string) {
		if (id !== 'original') return;
		last = false;
		setPref('spilled-lang', null);
	}
	function chooseSubtitles(id: string) {
		subtitles = id;
		setPref('spilled-subs', id === 'off' ? 'off' : id === 'auto' ? null : 'on');
		if (id !== 'off') setPref('spilled-subs-lang', id === 'auto' ? null : id);
	}
</script>

<Page title="Settings">
	<Panel title="Playback">
		<Choice
			icon="languages"
			label="Audio"
			options={[
				{ id: 'original', label: 'Original' },
				...(last ? [{ id: 'last', label: 'As last time', note: 'What you chose in the player' }] : [])
			]}
			selected={last ? 'last' : 'original'}
			onselect={chooseAudio}
		/>
		<Choice icon="captions" label="Subtitles" options={SUBTITLES} selected={subtitles} onselect={chooseSubtitles} />
		<ListItem
			icon="skip-forward"
			label="Autoplay next"
			checked={settings.autoplay}
			onchange={(on) => settings.setAutoplay(on)}
		/>
	</Panel>
	<Panel title="Appearance">
		<Choice icon="layers" label="Glass" options={GLASS} selected={settings.glass} onselect={(id) => settings.setGlass(id)} />
		<ListItem icon="eye" label="Reduce transparency" checked={settings.opaque} onchange={(on) => settings.setOpaque(on)} />
		<ListItem icon="settings-2" label="Reduce motion" checked={settings.still} onchange={(on) => settings.setStill(on)} />
	</Panel>
	<Panel title="Media and storage">
		<ListItem
			icon="hard-drive"
			label="Spilled Server"
			value={data.status.error ? 'Offline' : data.status.data ? 'Online' : ' '}
			href={owner ? '/settings/server' : undefined}
		/>
		<ListItem icon="download" label="Downloads" value={size ? bytes(size) : undefined} href="/downloads" />
	</Panel>
	<Panel title="Devices and help">
		<ListItem icon="tv" label="TV mode" checked={settings.tv} onchange={(on) => settings.setTv(on)} />
		{#if session?.account}<ListItem icon="smartphone" label="Remote control" href="/control" />{/if}
		<ListItem
			icon="circle-question-mark"
			label="About Spilled"
			value={data.status.data ? `Version ${data.status.data.version}` : ' '}
			href="/support"
		/>
	</Panel>
</Page>
