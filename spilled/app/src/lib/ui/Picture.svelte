<script lang="ts">
	import { artwork, imageFallback, type ImageRole } from '#lib/images.ts';

	type Props = {
		url: string | null | undefined;
		role: ImageRole;
		/** How wide it is drawn, so the browser can pick a size before layout. */
		sizes: string;
		width: number;
		height: number;
		alt?: string;
		/** The main picture of the page: load it first. */
		priority?: boolean;
	};
	let { url, role, sizes, width, height, alt = '', priority = false }: Props = $props();
	const art = $derived(artwork(url, role));
</script>

{#if art}
	<img
		{@attach imageFallback}
		srcset={art.srcset}
		sizes={art.srcset && sizes}
		src={art.src}
		{width}
		{height}
		{alt}
		loading={priority ? 'eager' : 'lazy'}
		fetchpriority={priority ? 'high' : undefined}
		decoding="async"
	/>
{/if}
