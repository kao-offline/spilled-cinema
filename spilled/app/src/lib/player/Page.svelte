<script lang="ts">
	import type { Play } from '../api/types.ts';
	import type { Snippet } from 'svelte';
	import { pageAddress, pageProgress } from './page.ts';

	/** A source that comes with its own player: that player, under a bar with ours. */
	let {
		play,
		at,
		title,
		bar,
		onprogress
	}: { play: Play; at: number; title: string; bar: Snippet; onprogress: (time: number, duration: number) => void } = $props();

	let frame = $state<HTMLIFrameElement>();
	const src = $derived(pageAddress(play, at));
	function heard(event: MessageEvent) {
		if (!frame || event.source !== frame.contentWindow || event.origin !== new URL(src).origin) return;
		const said = pageProgress(event.data);
		if (said) onprogress(said.time, said.duration);
	}
</script>

<svelte:window onmessage={heard} />

<div class="page">
	<div class="bar">{@render bar()}</div>
	{#key src}
		<iframe
			bind:this={frame}
			{src}
			title={`${title}, ${play.hostLabel}`}
			sandbox={play.page === 'clean' ? 'allow-scripts allow-same-origin allow-forms allow-presentation' : undefined}
			referrerpolicy="origin"
			allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
			allowfullscreen
		></iframe>
	{/key}
</div>

<style>
	.page {
		position: absolute;
		inset: 0;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		background: var(--screen);
	}
	.bar {
		display: flex;
		align-items: center;
		gap: var(--space-l);
		padding: calc(var(--space-s) + env(safe-area-inset-top)) var(--side) var(--space-s);
	}
	iframe {
		width: 100%;
		height: 100%;
		border: 0;
	}
</style>
