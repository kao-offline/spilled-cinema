<script lang="ts">
	import Glass from '../glass/Glass.svelte';
	import Icon from './Icon.svelte';

	type Press = 'up' | 'down' | 'left' | 'right' | 'confirm';
	/** The round pad of a remote: four ways and OK. */
	let { onpress }: { onpress: (action: Press) => void } = $props();
	const WAYS = [
		{ id: 'up', icon: 'chevron-up', label: 'Up' },
		{ id: 'left', icon: 'chevron-left', label: 'Left' },
		{ id: 'right', icon: 'chevron-right', label: 'Right' },
		{ id: 'down', icon: 'chevron-down', label: 'Down' }
	] as const;
</script>

<Glass role="group" aria-label="Move">
	<div>
		{#each WAYS as { id, icon, label } (id)}
			<button type="button" class={id} aria-label={label} onclick={() => onpress(id)}><Icon name={icon} /></button>
		{/each}
		<button type="button" class="ok type-head" data-first onclick={() => onpress('confirm')}>OK</button>
	</div>
</Glass>

<style>
	div {
		display: grid;
		width: var(--pad-size);
		height: var(--pad-size);
		--icon: var(--pad-icon);
		grid-template: '. up .' 1fr 'left ok right' var(--pad-ok) '. down .' 1fr / 1fr var(--pad-ok) 1fr;
	}
	button {
		display: grid;
		place-items: center;
		border-radius: var(--pill);
	}
	.up {
		grid-area: up;
	}
	.left {
		grid-area: left;
	}
	.right {
		grid-area: right;
	}
	.down {
		grid-area: down;
	}
	.ok {
		grid-area: ok;
		background: var(--glass-highlight);
	}
	@media (hover: hover) {
		button:hover {
			background: var(--hover);
		}
		.ok:hover {
			background: var(--track);
		}
	}
	button:active {
		background: var(--track);
	}
</style>
