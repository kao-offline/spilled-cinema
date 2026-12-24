<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import { untrack } from 'svelte';
	import { isHydrated } from '#lib/api/load.ts';
	import { TIMES } from '#lib/design/theme.ts';
	import { reducedMotion } from '#lib/glass/spring.ts';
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

	/** Fades in, unless it is there already. What came with the page simply shows. */
	const arrives: Attachment<HTMLImageElement> = (img) => {
		if (priority || !isHydrated() || img.complete || reducedMotion()) return;
		img.style.opacity = '0';
		const show = () => {
			img.style.opacity = '';
			img.animate({ opacity: [0, 1] }, parseInt(TIMES.calm));
		};
		img.addEventListener('load', show, { once: true });
		return () => img.removeEventListener('load', show);
	};
</script>

<!--
	The size is text: Svelte writes a number again when it takes over the page, on every picture.
	The address comes last: Safari starts loading at once when it isn't told `lazy` before it.
	`crossorigin` lets glass read the picture, and has to be the same wherever it is loaded.
-->
{#if art}
	<img
		{@attach imageFallback}
		{@attach under}
		{@attach untrack(() => arrives)}
		{alt}
		width={`${width}`}
		height={`${height}`}
		decoding="async"
		loading={priority ? 'eager' : 'lazy'}
		fetchpriority={priority ? 'high' : undefined}
		crossorigin={art.src.startsWith('https:') ? 'anonymous' : undefined}
		sizes={art.srcset && sizes}
		srcset={art.srcset}
		src={art.src}
	/>
{/if}
