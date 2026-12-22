<script lang="ts">
	import type { Provider, Query } from '#lib/api/index.ts';

	/** Shows only when the server said so. Not knowing yet is something else. */
	let { providers }: { providers: Query<Provider[]> | undefined } = $props();
</script>

{#if providers?.data?.length === 0}
	<p data-state="no-sources">This server has nothing to watch from yet.</p>
{/if}
