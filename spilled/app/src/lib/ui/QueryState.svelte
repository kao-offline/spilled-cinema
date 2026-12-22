<script lang="ts">
	import type { Query } from '#lib/api/query.svelte.ts';

	/** What to say while there is nothing to show yet. */
	let { query, onretry }: { query: Query<unknown>; onretry?: () => void } = $props();
</script>

{#if query.data === undefined}
	{#if query.error}
		<p role="alert">
			{query.error.message}
			{#if onretry && query.error.retryable}<button type="button" onclick={onretry}>Try again</button>{/if}
		</p>
	{:else}
		<p aria-busy="true">Loading…</p>
	{/if}
{/if}
