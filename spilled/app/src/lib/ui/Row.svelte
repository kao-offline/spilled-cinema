<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import Actions, { type Action } from './Actions.svelte';
	import CardView, { type Card } from './Card.svelte';
	import IconButton from './IconButton.svelte';
	import MoreLink from './MoreLink.svelte';
	import Seat from './Seat.svelte';
	import { px } from '../design/size.ts';

	/** A heading and cards: sideways in a row, or all of them with `all`. */
	interface Props {
		title?: string;
		/** Nothing yet: places for cards show instead. */
		cards: Card[] | undefined;
		kind?: 'poster' | 'still' | 'up-next';
		all?: boolean;
		/** How many pictures load at once. */
		eager?: number;
		/** Behind the heading: "View all", or a choice. */
		more?: { label: string; href?: string; onclick?: () => void } | undefined;
		refresh?: { onclick: () => void; busy: boolean } | undefined;
		/** Instead of cards, when there are none. */
		empty?: Snippet;
	}
	let { title, cards, kind = 'poster', all = false, eager = 0, more, refresh, empty }: Props = $props();
	const id = $props.id();
	const waiting = $derived(cards === undefined);

	let list = $state<HTMLElement>();
	/** Which ends there is more at. Unknown until the page is alive, and then nothing moves. */
	let ends = $state({ before: false, after: false });
	function look() {
		if (!list) return;
		const { scrollLeft, scrollWidth, clientWidth } = list;
		const next = { before: scrollLeft > 4, after: scrollLeft + clientWidth < scrollWidth - 4 };
		if (next.before !== ends.before || next.after !== ends.after) ends = next;
	}
	onMount(() => {
		if (!list || all) return;
		const observer = new ResizeObserver(look);
		observer.observe(list);
		return () => observer.disconnect();
	});
	$effect(() => {
		void cards;
		if (all) return;
		// Once the page is laid out for drawing, not in the middle of building it.
		const frame = requestAnimationFrame(look);
		return () => cancelAnimationFrame(frame);
	});
	const turn = (way: 1 | -1) =>
		list?.scrollBy({ left: way * (list.clientWidth - 2 * px('space-2xl')), behavior: 'smooth' });
	const arrows = $derived<Action[]>([
		{ icon: 'chevron-left', label: `Earlier in ${title}`, disabled: !ends.before, onclick: () => turn(-1) },
		{ icon: 'chevron-right', label: `Later in ${title}`, disabled: !ends.after, onclick: () => turn(1) }
	]);
</script>

<section aria-labelledby={title ? id : undefined} aria-busy={waiting || undefined}>
	{#if title}
		<div class="head">
			<h2 class="type-head" {id}>{title}</h2>
			<div class="tools">
				{#if more}<MoreLink {...more} />{/if}
				{#if refresh}
					<span class="refresh">
						<IconButton icon="refresh-cw" label="Refresh" size="small" onclick={refresh.onclick} busy={refresh.busy} />
					</span>
				{/if}
				{#if !all && cards?.length && (ends.before || ends.after)}
					<span class="arrows"><Actions size="small" flat={kind !== 'up-next'} actions={arrows} /></span>
				{/if}
			</div>
		</div>
	{/if}
	{#if cards?.length === 0}
		{@render empty?.()}
	{:else}
		<ul class={[kind, { all }]} bind:this={list} onscroll={all ? undefined : look}>
			{#if cards}
				{#each cards as card, n (card.id)}
					{#if all}<Seat><CardView {card} {kind} eager={n < eager} /></Seat>
					{:else}<li><CardView {card} {kind} eager={n < eager} /></li>{/if}
				{/each}
			{:else}
				{#each { length: all ? 12 : 6 }, n (n)}<li><CardView {kind} /></li>{/each}
			{/if}
		</ul>
	{/if}
</section>

<style>
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-m);
		min-height: var(--line-head);
		margin-bottom: var(--head-gap);
	}
	/* They are higher than the heading, which must not grow when they come. */
	.tools {
		display: flex;
		flex: none;
		align-items: center;
		gap: var(--space-l);
		height: 0;
	}
	ul {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: var(--poster-width);
		gap: var(--poster-line-gap) var(--poster-gap);
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scroll-snap-type: x proximity;
		scrollbar-width: none;
		/* From edge to edge of the screen, with room for the ring around a card. */
		margin: calc(-1 * var(--ring-room)) calc(-1 * var(--page-margin));
		padding: var(--ring-room) var(--page-margin);
		scroll-padding-inline: var(--page-margin);
	}
	ul::-webkit-scrollbar {
		display: none;
	}
	li {
		min-width: 0;
		scroll-snap-align: start;
	}
	.still,
	.up-next {
		grid-auto-columns: var(--still-width);
		gap: var(--card-gap);
	}
	.all {
		grid-auto-flow: row;
		grid-template-columns: repeat(auto-fill, minmax(var(--poster-least), 1fr));
		overflow: visible;
		margin: 0;
		padding: 0;
	}
	.all.still {
		grid-template-columns: repeat(auto-fill, minmax(var(--still-least), 1fr));
	}
	@media (hover: none) {
		.arrows {
			display: none;
		}
	}
	:global([data-size='tv']) :is(.arrows, .refresh) {
		display: none;
	}
</style>
