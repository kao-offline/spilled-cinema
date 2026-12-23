<script lang="ts">
	import { onMount } from 'svelte';
	import { getPref, setPref } from '#lib/prefs.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import Choice from '#lib/ui/Choice.svelte';
	import ListItem from '#lib/ui/ListItem.svelte';
	import Panel from '#lib/ui/Panel.svelte';

	const SUBTITLES = [
		{ id: 'auto', label: 'Auto' },
		{ id: 'off', label: 'Off' },
		{ id: 'cs', label: 'Czech' },
		{ id: 'en', label: 'English' },
		{ id: 'sk', label: 'Slovak' }
	];
	/** The language chosen last in the player. A title without it plays in its original one. */
	let last = $state(false);
	let subtitles = $state('auto');
	onMount(() => {
		last = getPref('spilled-lang') !== null;
		subtitles = getPref('spilled-subs') === 'off' ? 'off' : (getPref('spilled-subs-lang') ?? 'auto');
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

<Panel>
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
