<script lang="ts">
	import { page } from '$app/state';
	import Frame from './Frame.svelte';

	/** Every component of the app at all three sizes. Each size is a page of its own, so it is what a device gets. */
	const size = $derived(page.url.searchParams.get('size'));
	const SIZES = [
		{ id: 'phone', name: 'Phone', width: 390, height: 844, scale: 1 },
		// Smaller, so they fit beside each other.
		{ id: 'desktop', name: 'Computer', width: 1440, height: 1024, scale: 0.36 },
		{ id: 'tv', name: 'TV', width: 1920, height: 1080, scale: 0.3 }
	];
	const SHOWN = 844;
</script>

<svelte:head><title>Components · Spilled Cinema</title></svelte:head>

{#if size}
	<Frame {size} />
{:else}
	<main>
		<h1 class="type-title">Components</h1>
		<p class="type-body text-muted">
			The real ones, at all three sizes. Change them in src/lib/design/theme.ts. Hover, press and Tab show the other
			states.
		</p>
		<div class="sizes">
			{#each SIZES as { id, name, width, height, scale } (id)}
				<section>
					<h2 class="type-head"><a href="?size={id}">{name} · {width} × {height}</a></h2>
					<div style:width="{width * scale}px" style:height="{SHOWN}px">
						<iframe
							title={name}
							src="?size={id}"
							{width}
							height={SHOWN / scale}
							style:transform="scale({scale})"
						></iframe>
					</div>
				</section>
			{/each}
		</div>
	</main>
{/if}

<style>
	main {
		padding: var(--page-margin);
	}
	.sizes {
		display: flex;
		overflow-x: auto;
		gap: var(--space-2xl);
		margin-top: var(--space-2xl);
	}
	section {
		display: grid;
		flex: none;
		align-content: start;
		gap: var(--space-l);
	}
	section > div {
		overflow: hidden;
		border-radius: var(--panel-radius);
	}
	iframe {
		border: 0;
		transform-origin: 0 0;
	}
</style>
