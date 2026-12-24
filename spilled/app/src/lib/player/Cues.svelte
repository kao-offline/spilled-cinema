<script lang="ts">
	import { CUE_LOOK, type CueStyle } from './cue-style.ts';

	/** Lines of subtitles, in the look someone chose. */
	let { lines, style }: { lines: readonly string[]; style: CueStyle } = $props();
</script>

<div
	class="type-cue"
	style:--cue-size={CUE_LOOK.size[style.size]}
	style:--cue-color={CUE_LOOK.color[style.color]}
	style:--cue-back={CUE_LOOK.back[style.back]}
	style:--cue-edge={CUE_LOOK.edge[style.edge]}
>
	{#each lines as line, n (n)}<p><span>{line}</span></p>{/each}
</div>

<style>
	div {
		zoom: var(--cue-size);
		color: var(--cue-color);
		text-align: center;
		text-shadow: var(--cue-edge);
		text-wrap: balance;
		white-space: pre-line;
	}
	span {
		padding: var(--cue-pad);
		border-radius: var(--flag-radius);
		background: var(--cue-back);
		box-decoration-break: clone;
		-webkit-box-decoration-break: clone;
	}
</style>
