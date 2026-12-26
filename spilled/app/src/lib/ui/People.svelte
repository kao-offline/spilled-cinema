<script lang="ts">
	import type { TitleMeta } from '#lib/api/types.ts';

	/** Who made a film or series, and who is in it. */
	let { meta, limit = 12 }: { meta: TitleMeta; limit?: number } = $props();
	const cast = $derived(meta.cast.slice(0, limit));
</script>

<div>
	{#if meta.directors.length}<p class="type-body">Directed by {meta.directors.join(', ')}</p>{/if}
	{#if cast.length}
		<p class="type-small text-muted">
			{#each cast as { id, name }, n (n)}{#if n}{', '}{/if}{#if id}<a href={`/person/${id}`}>{name}</a>{:else}{name}{/if}{/each}
		</p>
	{/if}
</div>

<style>
	div {
		display: grid;
		gap: var(--space-m);
		max-width: var(--text-width);
	}
	a {
		border-radius: var(--space-2xs);
	}
	@media (hover: hover) {
		a:hover {
			text-decoration: underline;
			text-underline-offset: 0.18em;
		}
	}
</style>
