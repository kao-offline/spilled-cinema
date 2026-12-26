<script lang="ts">
	import { ICONS, type IconName } from './icons.ts';

	let { name, small = false }: { name: IconName; small?: boolean } = $props();
</script>

<svg viewBox="0 0 24 24" aria-hidden="true" class={{ small, solid: name === 'play' || name === 'pause' }}>
	<!-- From our own list of icons. -->
	{@html ICONS[name]}
</svg>

<style>
	svg {
		display: block;
		flex: none;
		width: var(--icon);
		height: var(--icon);
		fill: none;
		stroke: currentColor;
		stroke-width: var(--icon-stroke);
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.small {
		width: var(--small-icon);
		height: var(--small-icon);
	}
	.solid {
		fill: currentColor;
	}
</style>
