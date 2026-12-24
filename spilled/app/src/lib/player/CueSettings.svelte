<script lang="ts">
	import { settings } from '../settings.svelte.ts';
	import Choice from '../ui/Choice.svelte';
	import ListItem from '../ui/ListItem.svelte';
	import { CUE_CHOICES, CUE_PARTS, writeCues, type CuePart } from './cue-style.ts';
	import Cues from './Cues.svelte';

	/** The look of subtitles, with a line that shows it. */
	const choicesOf = (part: CuePart): { id: string; label: string }[] => [...CUE_CHOICES[part]];
</script>

<div class="sample"><Cues lines={['This is how subtitles look']} style={settings.cues} /></div>
<ul>
	{#each CUE_PARTS as { id, label } (id)}
		<Choice {label} options={choicesOf(id)} selected={settings.cues[id]} onselect={(choice) => settings.setCue(id, choice)} />
	{/each}
	{#if writeCues(settings.cues)}
		<ListItem label="Back to the usual look" onclick={() => settings.resetCues()} />
	{/if}
</ul>

<style>
	.sample {
		display: grid;
		min-height: var(--cue-sample);
		place-items: center;
		overflow: hidden;
		margin-bottom: var(--space-s);
		padding: var(--space-m);
		border-radius: var(--option-radius);
		background: var(--cue-scene);
	}
</style>
