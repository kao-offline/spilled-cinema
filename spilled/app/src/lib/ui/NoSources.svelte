<script lang="ts">
	import type { Provider, Query } from '#lib/api/index.ts';

	import { placesToWatch } from '#lib/api/format.ts';

	/** Shows only when the server said so. Not knowing yet is something else. */
	let { providers }: { providers: Query<Provider[]> | undefined } = $props();
</script>

{#if providers?.data && !placesToWatch(providers.data).length}
	<p data-state="no-sources">This server has nothing to watch from yet.</p>
{/if}
