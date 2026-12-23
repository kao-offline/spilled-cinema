<script lang="ts">
	import { placesToWatch } from '#lib/api/format.ts';
	import type { Provider, Query } from '#lib/api/index.ts';
	import PageState from './PageState.svelte';

	/** Shows only when the server said so. Not knowing yet is something else. */
	let { providers }: { providers: Query<Provider[]> | undefined } = $props();
</script>

{#if providers?.data && !placesToWatch(providers.data).length}
	<PageState
		title="Nothing to watch from yet"
		text="This server has nothing to watch from yet. Its owner can add films or a source."
		state="no-sources"
	/>
{/if}
