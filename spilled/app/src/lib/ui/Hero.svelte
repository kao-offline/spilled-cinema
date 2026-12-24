<script lang="ts">
	import type { Snippet } from 'svelte';
	import { artwork, imageFallback } from '#lib/images.ts';
	import Icon from './Icon.svelte';

	/** One film or series over its picture: its name, a line about it, some text and what to do. */
	interface Props {
		title: string;
		/** The film's own lettering. Its name is read out instead. */
		logo?: string | null | undefined;
		meta: (string | number | null | undefined | false)[];
		rating?: number | null | undefined;
		text?: string | null | undefined;
		/** Home puts it in the middle, a title's page at the side. */
		kind?: 'home' | 'title';
		children?: Snippet;
	}
	let { title, logo, meta, rating, text, kind = 'title', children }: Props = $props();
	const art = $derived(artwork(logo, 'logo'));
	const facts = $derived(meta.filter(Boolean));
</script>

<div class={kind}>
	<svelte:element this={kind === 'home' ? 'h2' : 'h1'} class={['type-hero', 'name', { long: title.length > 16 }]}>
		{#if art}
			<img {@attach imageFallback} src={art.src} alt={title} width="500" height="190" fetchpriority="high" />
		{:else}{title}{/if}
	</svelte:element>
	<p class="type-meta facts">
		{#if rating}
			<span class="rating">{#if kind === 'home'}<Icon name="award" small />{/if}{rating.toFixed(1)}</span>
		{/if}
		{#each facts as fact, n (n)}<span>{fact}</span>{/each}
		<!-- Holds the line while nothing is known yet. -->
		{#if !rating && !facts.length}&nbsp;{/if}
	</p>
	{#if text !== undefined}<p class="type-body text">{text || ' '}</p>{/if}
	<div class="buttons">{@render children?.()}</div>
</div>

<style>
	div {
		text-shadow: var(--text-shadow);
	}
	.home {
		display: grid;
		justify-items: center;
		width: 100%;
		max-width: var(--home-width);
		margin-left: auto;
		text-align: center;
	}
	.title {
		max-width: var(--text-width);
	}
	.name {
		display: flex;
		min-height: var(--line-hero);
		align-items: flex-end;
		text-wrap: balance;
	}
	/* A long name in the largest letters would fill a phone. */
	.long {
		--type-hero: var(--type-hero-long);
	}
	.home .name {
		justify-content: center;
	}
	img {
		width: auto;
		max-width: 100%;
		height: var(--logo-art-height);
		object-fit: contain;
		object-position: 0 100%;
	}
	.home img {
		object-position: 50% 100%;
	}
	.facts {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		margin-top: var(--space-m);
	}
	.home .facts {
		justify-content: center;
	}
	.facts > span + span::before {
		content: '·';
		margin-inline: var(--fact-gap);
	}
	.rating {
		display: inline-flex;
		align-items: center;
		gap: var(--space-s);
	}
	.text {
		display: -webkit-box;
		overflow: hidden;
		margin-top: var(--space-l);
		-webkit-box-orient: vertical;
		-webkit-line-clamp: var(--hero-lines);
		line-clamp: var(--hero-lines);
		text-wrap: pretty;
	}
	.home .text {
		display: var(--home-text);
		max-width: var(--home-text-width);
	}
	/* On a TV only the one thing to press. The rest is in the menu. */
	:global([data-size='tv']) .home .buttons > :global(:nth-child(n + 2)) {
		display: none;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--action-gap);
		margin-top: var(--hero-gap);
	}
</style>
