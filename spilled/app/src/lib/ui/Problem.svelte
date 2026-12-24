<script lang="ts">
	import { tabCache, type Query } from '#lib/api/index.ts';
	import PageState from './PageState.svelte';

	/** What to say when an answer didn't come. Nothing while there is one, or while it is on its way. */
	let { query, title = "This didn't load" }: { query: Query<unknown> | undefined; title?: string } = $props();
	const error = $derived(query && query.data === undefined ? query.error : undefined);
	let busy = $state(false);
	async function retry() {
		busy = true;
		await tabCache().refresh(query!, { persist: true });
		busy = false;
	}
</script>

{#if error}
	<PageState
		alert
		{title}
		text={error.message}
		state="error"
		action={error.retryable
			? { label: 'Try again', icon: 'refresh-cw', onclick: retry, busy }
			: undefined}
	/>
{/if}
