<script lang="ts">
	import Picture from './Picture.svelte';

	/** Someone's photo and a few words about them. */
	let { photo, text }: { photo: string | null | undefined; text: string | null | undefined } = $props();
	let open = $state(false);
</script>

<div>
	<span class="photo">
		{#if photo}<Picture url={photo} role="poster" sizes="240px" width={200} height={300} priority />{/if}
	</span>
	{#if text}
		<button type="button" class={['type-body', { open }]} aria-expanded={open} onclick={() => (open = !open)}>{text}</button>
	{/if}
</div>

<style>
	div {
		display: flex;
		align-items: flex-start;
		gap: var(--space-xl);
	}
	.photo {
		flex: none;
		width: var(--portrait-width);
		aspect-ratio: 2 / 3;
		overflow: hidden;
		border-radius: var(--poster-radius);
		background: var(--slate);
	}
	.photo :global(img) {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	button {
		display: -webkit-box;
		overflow: hidden;
		max-width: var(--text-width);
		border-radius: var(--space-s);
		text-align: left;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 8;
		line-clamp: 8;
	}
	.open {
		display: block;
	}
</style>
