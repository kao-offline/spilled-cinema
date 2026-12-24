<script lang="ts">
	import Icon from './Icon.svelte';
	import Picture from './Picture.svelte';

	/** Pictures to pick one of. Without options it holds places for them. */
	interface Props {
		label: string;
		kind: 'backdrop' | 'banner' | 'poster' | 'logo';
		options: { id: string; image: string }[] | undefined;
		selected: string | undefined;
		onselect: (id: string) => void;
	}
	let { label, kind, options, selected, onselect }: Props = $props();
</script>

<div class={['grid', kind]} role="radiogroup" aria-label={label} aria-busy={!options || undefined}>
	{#if options}
		{#each options as { id, image }, n (id)}
			{const chosen = $derived(id === selected)}
			<button type="button" role="radio" aria-checked={chosen} aria-label={`${label} ${n + 1}`} onclick={() => onselect(id)}>
				<Picture
					url={image}
					role={kind === 'poster' ? 'poster' : kind === 'logo' ? 'logo' : 'still'}
					sizes={kind === 'poster' ? '(min-width: 720px) 15vw, 31vw' : '(min-width: 720px) 31vw, 92vw'}
					width={kind === 'poster' ? 200 : 424}
					height={kind === 'poster' ? 300 : 239}
				/>
				{#if chosen}<span class="check"><Icon name="check" small /></span>{/if}
			</button>
		{/each}
	{:else}
		{#each { length: 6 }, n (n)}<span class="place"></span>{/each}
	{/if}
</div>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(var(--still-least), 1fr));
		gap: var(--card-gap);
	}
	.poster {
		grid-template-columns: repeat(auto-fill, minmax(var(--poster-least), 1fr));
		gap: var(--poster-gap);
	}
	button,
	.place {
		position: relative;
		width: 100%;
		aspect-ratio: 16 / 9;
		border-radius: var(--card-radius);
		background: var(--slate);
	}
	.poster button,
	.poster .place {
		aspect-ratio: 2 / 3;
		border-radius: var(--poster-radius);
	}
	button :global(img) {
		width: 100%;
		height: 100%;
		border-radius: inherit;
		object-fit: cover;
	}
	.logo button :global(img) {
		padding: var(--space-xl);
		object-fit: contain;
	}
	[aria-checked='true'] {
		box-shadow: 0 0 0 var(--choice-ring) var(--fill);
	}
	.check {
		position: absolute;
		top: var(--space-m);
		right: var(--space-m);
		display: grid;
		width: var(--choice-badge);
		aspect-ratio: 1;
		place-items: center;
		border-radius: var(--pill);
		background: var(--primary);
		color: var(--ink);
	}
	@media (hover: hover) {
		button:hover :global(img) {
			filter: brightness(1.12);
		}
	}
</style>
