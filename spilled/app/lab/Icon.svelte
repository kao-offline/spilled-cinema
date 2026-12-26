<script lang="ts" module>
	const PATHS = {
		home: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1Z',
		explore: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm3.6 5.4-2 5.2-5.2 2 2-5.2Z',
		vault: 'M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1Z',
		downloads: 'M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M5 20h14',
		search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 4 4',
		play: 'M8 5.5v13l11-6.5Z',
		plus: 'M12 5v14M5 12h14',
		back: 'M14.5 5 8 12l6.5 7',
		close: 'm6 6 12 12M18 6 6 18'
	};
	export type IconName = keyof typeof PATHS;
</script>

<script lang="ts">
	let { name }: { name: IconName } = $props();
</script>

<svg viewBox="0 0 24 24" aria-hidden="true" class={{ solid: name === 'play' }}><path d={PATHS[name]} /></svg>

<style>
	svg {
		display: block;
		flex: none;
		width: 24px;
		height: 24px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.9;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.solid {
		fill: currentColor;
	}
</style>
