<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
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
		/** Glass may lie on it. See `backdrop`. */
		under?: Attachment<HTMLElement>;
	};
	let { url, role, sizes, width, height, alt = '', priority = false, under }: Props = $props();
	const art = $derived(artwork(url, role));
</script>

<!--
	The size is text: Svelte writes a number again when it takes over the page, on every picture.
	`crossorigin` lets glass read the picture, and has to be the same wherever it is loaded.
-->
{#if art}
	<img
		{@attach imageFallback}
		{@attach under}
		crossorigin={art.src.startsWith('https:') ? 'anonymous' : undefined}
		srcset={art.srcset}
		sizes={art.srcset && sizes}
		src={art.src}
		width={`${width}`}
		height={`${height}`}
		{alt}
		loading={priority ? 'eager' : 'lazy'}
		fetchpriority={priority ? 'high' : undefined}
		decoding="async"
	/>
{/if}
