<script lang="ts">
	/** Only the picture of a switch. The line around it is what gets pressed. */
	let { on }: { on: boolean } = $props();
</script>

<span class={{ on }}></span>

<style>
	span {
		position: relative;
		flex: none;
		width: var(--switch-width);
		height: var(--switch-height);
		border-radius: var(--pill);
		background: var(--switch-off);
		transition: background-color var(--time-quick);
		--knob: calc(var(--switch-height) - 2 * var(--switch-pad));
	}
	span::after {
		content: '';
		position: absolute;
		top: var(--switch-pad);
		left: var(--switch-pad);
		width: var(--knob);
		height: var(--knob);
		border-radius: var(--pill);
		background: var(--primary);
		transition:
			translate var(--time-quick) var(--time-ease),
			background-color var(--time-quick);
	}
	.on {
		background: var(--primary);
	}
	.on::after {
		translate: calc(var(--switch-width) - var(--switch-height));
		background: var(--ink);
	}
</style>
