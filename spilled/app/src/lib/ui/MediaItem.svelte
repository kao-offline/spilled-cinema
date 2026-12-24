<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';
	import Picture from './Picture.svelte';
	import Progress from './Progress.svelte';

	/** A line with a small picture: an episode, or something downloaded. */
	interface Props {
		title: string;
		note?: string | undefined;
		/** A second line, which a phone leaves out. */
		more?: string | undefined;
		image?: string | null | undefined;
		href?: string | undefined;
		/** On the picture, for something watched in part. */
		watched?: number | undefined;
		/** Below the words, for something on its way. */
		progress?: number | undefined;
		waiting?: boolean;
		size?: 'episode' | 'file';
		/** Round buttons at its end. */
		actions?: Snippet;
	}
	let { title, note, more, image, href, watched, progress, waiting = false, size = 'episode', actions }: Props = $props();
</script>

<li class={size}>
	<svelte:element this={href ? 'a' : 'div'} {href} class="main">
		<span class="art">
			{#if image}
				<Picture url={image} role="still" sizes="(min-width: 720px) 232px, 122px" width={232} height={131} />
			{:else if size === 'file'}
				<Icon name="film" />
			{/if}
			{#if watched}<span class="seen"><Progress value={watched} label="Watched" /></span>{/if}
		</span>
		<span class="words">
			<span class={['name', size === 'file' ? 'type-head' : 'type-card']}>{title}</span>
			{#if note !== undefined}<span class="type-small note">{note || ' '}</span>{/if}
			{#if more !== undefined}<span class="type-small text-soft extra">{more || ' '}</span>{/if}
			{#if waiting || progress !== undefined}<span class="going"><Progress value={progress} label="Downloaded" /></span>{/if}
		</span>
	</svelte:element>
	{#if actions}<span class="actions">{@render actions()}</span>{/if}
</li>

<style>
	li {
		display: flex;
		align-items: center;
		gap: var(--space-m);
	}
	.episode {
		border-bottom: 1px solid var(--divider);
	}
	.main {
		display: flex;
		flex: 1;
		min-width: 0;
		align-items: center;
		gap: var(--media-gap);
		padding-block: var(--media-row-pad);
		border-radius: var(--still-radius);
	}
	.art {
		position: relative;
		display: grid;
		flex: none;
		width: var(--media-still);
		place-items: center;
		aspect-ratio: 16 / 9;
		overflow: hidden;
		border-radius: var(--still-radius);
		background: var(--slate);
	}
	.file .art {
		width: var(--media-small-still);
	}
	.art :global(img) {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.seen {
		position: absolute;
		right: var(--space-s);
		bottom: var(--space-xs);
		left: var(--space-s);
	}
	.words {
		display: grid;
		flex: 1;
		min-width: 0;
		gap: var(--space-xs);
	}
	/* The name of a file on a phone is as big as an episode's. */
	.name {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	.extra {
		display: var(--episode-more);
	}
	.going {
		max-width: var(--file-line);
		margin-top: var(--space-xs);
	}
	.actions {
		display: flex;
		flex: none;
		gap: var(--space-s);
	}
	.episode .actions {
		display: var(--episode-more);
	}
	@media (hover: hover) {
		a.main:hover .name {
			text-decoration: underline;
			text-decoration-thickness: 1px;
			text-underline-offset: 0.18em;
		}
	}
	@media (max-width: 719px) {
		.name.type-head {
			font: var(--type-card);
		}
	}
</style>
