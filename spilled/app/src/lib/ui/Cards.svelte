<script lang="ts" module>
	export type Card = {
		id: string;
		href: string;
		title: string;
		note?: string | null;
		image?: string | null;
		progress?: number;
	};
</script>

<script lang="ts">
	import type { ImageRole } from '#lib/images.ts';
	import Picture from './Picture.svelte';

	let {
		cards,
		role = 'poster',
		eager = 0
	}: { cards: Card[]; role?: ImageRole; eager?: number } = $props();
	const wide = $derived(role === 'still' || role === 'banner');
</script>

<ul>
	{#each cards as card, i (card.id)}
		<li>
			<a href={card.href}>
				<Picture
					url={card.image}
					{role}
					sizes={wide ? '300px' : '185px'}
					width={wide ? 300 : 185}
					height={wide ? 169 : 278}
					priority={i < eager}
				/>
				<span>{card.title}</span>
				{#if card.note}<small>{card.note}</small>{/if}
			</a>
			{#if card.progress}<progress value={card.progress} aria-label="Watched"></progress>{/if}
		</li>
	{/each}
</ul>
