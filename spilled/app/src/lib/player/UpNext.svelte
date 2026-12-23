<script lang="ts">
	import { LOOK } from '../design/theme.ts';
	import Glass from '../glass/Glass.svelte';
	import Button from '../ui/Button.svelte';
	import Buttons from '../ui/Buttons.svelte';
	import Picture from '../ui/Picture.svelte';

	/** The next episode, before it starts by itself. */
	interface Props {
		label: string;
		title: string;
		image: string | null | undefined;
		/** Without it the episode waits for a press. */
		seconds: number | undefined;
		onplay: () => void;
		oncancel: () => void;
	}
	let { label, title, image, seconds, onplay, oncancel }: Props = $props();
</script>

<section aria-label="Up next">
	<Glass radius="var(--sheet-radius)" frost={LOOK.sheetBlur} wide>
		<div>
			<h2 class="type-head">
				{seconds === undefined ? 'Up next' : `Up next in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`}
			</h2>
			<span class="art">
				{#if image}<Picture url={image} role="still" sizes="410px" width={410} height={231} />{/if}
			</span>
			<p class="type-body">{[label, title].filter(Boolean).join(' · ')}</p>
			<Buttons>
				<Button kind="primary" onclick={onplay} data-first>Play now</Button>
				<Button onclick={oncancel}>Cancel</Button>
			</Buttons>
		</div>
	</Glass>
</section>

<style>
	section {
		position: absolute;
		z-index: 2;
		right: max(var(--page-margin), env(safe-area-inset-right));
		bottom: calc(var(--next-foot) + env(safe-area-inset-bottom));
		width: min(var(--next-width), 100% - 2 * var(--page-margin));
	}
	div {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: start;
		gap: var(--space-l);
		padding: var(--space-xl);
		--button-width: var(--next-button);
		--button-pad: var(--space-m);
	}
	.art {
		width: var(--next-art);
		max-width: 100%;
		aspect-ratio: 16 / 9;
		overflow: hidden;
		border-radius: var(--still-radius);
		background: var(--slate);
	}
	.art :global(img) {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	@container player (max-height: 479px) {
		.art {
			display: none;
		}
	}
</style>
