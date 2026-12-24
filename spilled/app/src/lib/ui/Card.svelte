<script lang="ts" module>
	export type Card = {
		id: string;
		href: string;
		title: string;
		note?: string | null | undefined;
		/** A line below the name of a wide picture. */
		about?: string | undefined;
		image?: string | null | undefined;
		/** The title's own lettering, for a wide picture without words. */
		logo?: string | null | undefined;
		/** The picture is a poster, also where a wide one belongs. */
		tall?: boolean | undefined;
		progress?: number | undefined;
	};
</script>

<script lang="ts">
	import type { ImageRole } from '#lib/images.ts';
	import { SHADES } from '../design/theme.ts';
	import { backdrop } from '../glass/backdrop.ts';
	import Picture from './Picture.svelte';
	import Progress from './Progress.svelte';

	/** A film or series. `up-next` has its name on the picture. Without a card it holds the place of one. */
	interface Props {
		card?: Card | undefined;
		kind?: 'poster' | 'still' | 'up-next';
		eager?: boolean;
	}
	let { card, kind = 'poster', eager = false }: Props = $props();
	const wide = $derived(kind === 'still' || kind === 'up-next');
	const role = $derived<ImageRole>(wide ? 'still' : 'poster');
	const sizes = $derived(
		wide ? '(min-width: 720px) 24vw, 61vw' : '(min-width: 720px) 15vw, 31vw'
	);
</script>

{#snippet inside()}
	<span class={['art', kind, { tall: wide && card?.tall }]}>
		{#if card?.image}
			<Picture
				url={card.image}
				{role}
				{sizes}
				width={wide ? 313 : 202}
				height={wide ? 176 : 303}
				priority={eager}
				under={backdrop(0, kind === 'up-next' ? SHADES.card[1] : undefined)}
			/>
			{#if kind === 'still' && card.logo}
				<span class="logo"><Picture url={card.logo} role="logo" sizes="20vw" width={250} height={95} /></span>
			{/if}
		{:else if card && kind !== 'up-next'}
			<span class="name type-card">{card.title}</span>
		{/if}
		{#if kind === 'up-next'}
			<span class="on">
				{#if card}
					<span class="type-card line">{card.title}</span>
					<span class="type-small line">{card.note || ' '}</span>
					<Progress value={card.progress ?? 0} label="Watched" />
				{:else}
					<span class="bar long"></span><span class="bar"></span>
				{/if}
			</span>
		{/if}
	</span>
	{#if kind !== 'up-next'}
		<span class={['caption', { posters: kind === 'poster' }]}>
			{#if card}
				<span class={['line', kind === 'still' ? 'type-label' : 'type-action']}>{card.title}</span>
				{#if kind !== 'still'}<span class="type-small text-soft line">{card.note || ' '}</span>
				{:else if card.about}<span class="type-meta text-muted line">{card.about}</span>{/if}
			{:else}
				<span class="bar long"></span>
				{#if kind !== 'still'}<span class="bar"></span>{/if}
			{/if}
		</span>
	{/if}
{/snippet}

{#if card?.href}
	<!-- Its name is there for screen readers also where only the poster shows. -->
	<a href={card.href} aria-label={kind === 'poster' ? [card.title, card.note].filter(Boolean).join(', ') : undefined}>
		{@render inside()}
	</a>
{:else}
	<div class={{ waits: !card }} aria-hidden={!card || undefined}>{@render inside()}</div>
{/if}

<style>
	a,
	div {
		display: block;
		border-radius: var(--poster-radius);
	}
	/* The ring goes around the picture, not around its name. */
	a:focus,
	a:focus-visible {
		outline: none;
	}
	a:focus-visible .art,
	:global([data-size='tv']) a:focus .art {
		outline: var(--focus-width) solid var(--focus);
		outline-offset: var(--focus-gap);
	}
	.art {
		position: relative;
		display: block;
		aspect-ratio: 2 / 3;
		border-radius: var(--poster-radius);
		background: var(--slate);
	}
	.still,
	.up-next {
		aspect-ratio: 16 / 9;
		border-radius: var(--card-radius);
	}
	.art :global(img) {
		width: 100%;
		height: 100%;
		border-radius: inherit;
		object-fit: cover;
	}
	/* Faces are in the upper part of a poster. */
	.tall > :global(img) {
		object-position: 50% 22%;
	}
	.logo {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: flex-end;
		justify-content: center;
		padding: var(--card-pad);
		border-radius: inherit;
		background: var(--shade-card);
	}
	.logo :global(img) {
		width: auto;
		max-width: 72%;
		height: auto;
		max-height: 44%;
		border-radius: 0;
		object-fit: contain;
	}
	.name {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		padding: var(--space-m);
		text-align: center;
	}
	.on {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		gap: var(--space-2xs);
		padding: var(--card-pad);
		border-radius: inherit;
		background: var(--shade-card);
	}
	.on > :global(:last-child:not(.bar)) {
		margin-top: var(--space-xs);
	}
	.waits .on {
		background: none;
	}
	.caption {
		display: grid;
		gap: var(--space-2xs);
		margin-top: var(--caption-gap);
	}
	.posters {
		display: var(--poster-caption);
	}
	.line {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.bar {
		display: block;
		width: 45%;
		height: var(--space-m);
		margin-block: var(--space-2xs);
		border-radius: var(--pill);
		background: var(--slate-line);
	}
	.long {
		width: 65%;
	}
	.waits .art,
	.waits .bar {
		animation: breathe var(--time-wait) ease-in-out infinite alternate;
	}
	@keyframes breathe {
		to {
			opacity: 0.55;
		}
	}
	@media (hover: hover) {
		.art :global(img) {
			transition: filter var(--time-quick);
		}
		a:hover .art :global(img) {
			filter: brightness(1.12);
		}
	}
	a:active .art {
		scale: 0.985;
	}
	.art {
		transition: scale var(--time-quick) var(--time-ease);
	}
</style>
