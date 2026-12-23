<script lang="ts">
	import type { Notice } from '../app.svelte.ts';
	import Icon from './Icon.svelte';
	import { drop, fade } from './motion.ts';
	import Picture from './Picture.svelte';

	/**
	 * A short message at the top of the screen, white so nobody misses it. Its place is always
	 * there for screen readers, which only hear changes.
	 */
	let { notice, onclose }: { notice: (Notice & { id: number }) | undefined; onclose: () => void } = $props();
</script>

<div class="place" role="status" aria-live="polite">
	{#each notice ? [notice] : [] as { id, text, icon, image, action } (id)}
		<div class="notice" in:drop out:fade>
			{#if image}
				<span class="art"><Picture url={image} role="poster" sizes="44px" width={44} height={66} priority /></span>
			{/if}
			{#if icon}<Icon name={icon} />{/if}
			<p class="type-label">{text}</p>
			{#if action}
				<button
					type="button"
					class="type-label"
					onclick={() => {
						onclose();
						action.onclick();
					}}
				>
					{action.label}
				</button>
			{/if}
		</div>
	{/each}
</div>

<style>
	.place {
		position: fixed;
		z-index: 50;
		top: calc(var(--notice-top) + env(safe-area-inset-top));
		right: var(--page-margin);
		left: var(--page-margin);
		display: grid;
		justify-items: center;
		pointer-events: none;
	}
	/* The next one comes over the one that goes. */
	.notice {
		display: flex;
		grid-area: 1 / 1;
		align-items: center;
		gap: var(--space-m);
		max-width: min(100%, var(--notice-width));
		padding: var(--space-m) var(--space-xl) var(--space-m) var(--space-l);
		border-radius: var(--field-radius);
		background: var(--primary);
		box-shadow: var(--float);
		color: var(--ink);
		pointer-events: auto;
	}
	.notice > :global(svg) {
		flex: none;
	}
	.art {
		flex: none;
		width: var(--notice-art);
		aspect-ratio: 1;
		overflow: hidden;
		border-radius: var(--space-s);
	}
	.art :global(img) {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	button {
		flex: none;
		margin: calc(-1 * var(--space-s)) calc(-1 * var(--space-m)) calc(-1 * var(--space-s)) 0;
		padding: var(--space-m);
		border-radius: var(--option-radius);
		text-decoration: underline;
		text-underline-offset: 0.18em;
	}
	button:focus-visible {
		outline-color: var(--ink);
		outline-offset: calc(-1 * var(--focus-width));
	}
</style>
