<script lang="ts">
	import { currentSize } from '../design/size.ts';
	import { SHADES } from '../design/theme.ts';
	import { backdrop } from '../glass/backdrop.ts';
	import { artwork } from '#lib/images.ts';
	import Picture from './Picture.svelte';

	/** The wide picture behind the top of a page, dark enough for the text on it. */
	interface Props {
		url: string | null | undefined;
		/** Which of the theme's shades, and with it which height. */
		kind?: 'home' | 'title' | 'page';
		/** It is what the page is about, so the browser loads it before any script. */
		priority?: boolean;
	}
	let { url, kind = 'page', priority = false }: Props = $props();
	const art = $derived(priority ? artwork(url, 'hero') : undefined);
	const shade = () => SHADES[kind][['phone', 'desktop', 'tv'].indexOf(currentSize())]!;
</script>

<svelte:head>
	{#if art}
		<link
			rel="preload"
			as="image"
			href={art.src}
			imagesrcset={art.srcset}
			imagesizes={art.srcset && '100vw'}
			crossorigin={art.src.startsWith('https:') ? 'anonymous' : undefined}
			fetchpriority="high"
		/>
	{/if}
</svelte:head>

<div class={kind} aria-hidden="true">
	{#key url}
		<Picture {url} role="hero" sizes="100vw" width={1280} height={720} {priority} under={backdrop(0, shade)} />
	{/key}
	<span></span>
</div>

<style>
	div {
		position: absolute;
		z-index: -1;
		top: 0;
		right: 0;
		left: 0;
		height: var(--backdrop-height);
		overflow: hidden;
		--shade: var(--shade-page);
	}
	.home {
		height: var(--home-height);
		--shade: var(--shade-home);
	}
	.title {
		height: var(--title-height);
		--shade: var(--shade-title);
	}
	div :global(img) {
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: 50% 25%;
		animation: show var(--time-calm);
	}
	@keyframes show {
		from {
			opacity: 0;
		}
	}
	span {
		position: absolute;
		inset: 0;
		background: var(--shade);
	}
</style>
