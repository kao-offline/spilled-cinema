<script lang="ts">
	import { settings, type GlassChoice } from '#lib/settings.svelte.ts';
	import Choice from '#lib/ui/Choice.svelte';
	import ListItem from '#lib/ui/ListItem.svelte';
	import Panel from '#lib/ui/Panel.svelte';

	const GLASS: { id: GlassChoice; label: string; note: string }[] = [
		{ id: 'auto', label: 'Auto', note: 'As much as this device does smoothly' },
		{ id: 'full', label: 'Full', note: 'Bends what is behind it' },
		{ id: 'simple', label: 'Simple', note: 'Only blurs what is behind it' },
		{ id: 'solid', label: 'Solid', note: 'Nothing shows through' }
	];
</script>

<Panel>
	<Choice icon="layers" label="Glass" options={GLASS} selected={settings.glass} onselect={(id) => settings.setGlass(id)} />
	<ListItem icon="eye" label="Reduce transparency" checked={settings.opaque} onchange={(on) => settings.setOpaque(on)} />
	<ListItem icon="settings-2" label="Reduce motion" checked={settings.still} onchange={(on) => settings.setStill(on)} />
</Panel>
