<script lang="ts">
	import { onMount } from 'svelte';
	import { spokenIn } from '#lib/languages.ts';
	import { getPref, setPref } from '#lib/prefs.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import Choice from '#lib/ui/Choice.svelte';
	import ListItem from '#lib/ui/ListItem.svelte';
	import { unfold } from '#lib/ui/motion.ts';
	import Panel from '#lib/ui/Panel.svelte';
	import CueSettings from '#lib/player/CueSettings.svelte';
	import { FITS } from '#lib/player/fit.ts';

	const LANGUAGES = [
		{ id: 'cs', label: 'Czech', flag: 'cs' },
		{ id: 'sk', label: 'Slovak', flag: 'sk' },
		{ id: 'en', label: 'English', flag: 'en' }
	];
	const SUBTITLES = [
		{ id: 'auto', label: 'Auto' },
		{ id: 'off', label: 'Off' },
		...LANGUAGES
	];
	const AUDIO = [{ id: 'original', label: 'Original' }, ...LANGUAGES];
	/** Also what was chosen last in the player. A title without it plays in its original one. */
	let audio = $state('original');
	let subtitles = $state('auto');
	let styling = $state(false);
	onMount(() => {
		audio = AUDIO.find(({ id }) => id === spokenIn(getPref('spilled-lang')))?.id ?? 'original';
		subtitles = getPref('spilled-subs') === 'off' ? 'off' : (getPref('spilled-subs-lang') ?? 'auto');
	});
	function chooseAudio(id: string) {
		audio = id;
		setPref('spilled-lang', id === 'original' ? null : id);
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
		options={AUDIO}
		selected={audio}
		onselect={chooseAudio}
	/>
	<Choice icon="captions" label="Subtitles" options={SUBTITLES} selected={subtitles} onselect={chooseSubtitles} />
	<ListItem icon="settings-2" label="Subtitle style" expanded={styling} onclick={() => (styling = !styling)}>
		{#if styling}<div class="below" transition:unfold><div><CueSettings /></div></div>{/if}
	</ListItem>
	<Choice icon="maximize" label="Screen fit" options={FITS} selected={settings.fit} onselect={(id) => settings.setFit(id)} />
	<ListItem
		icon="skip-forward"
		label="Autoplay next"
		checked={settings.autoplay}
		onchange={(on) => settings.setAutoplay(on)}
	/>
</Panel>

<style>
	.below {
		width: 100%;
	}
	.below > div {
		padding: 0 var(--space-m) var(--space-m);
	}
</style>
