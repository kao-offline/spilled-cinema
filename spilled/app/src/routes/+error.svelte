<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';

	const missing = $derived(page.status === 404);
	let retrying = $state(false);
	async function retry(): Promise<void> {
		retrying = true;
		try {
			await invalidateAll();
		} finally {
			retrying = false;
		}
	}
</script>

<Page title={missing ? 'This page does not exist' : 'Something went wrong'} kind="narrow">
	<PageState
		title={missing ? 'Nothing is here' : 'That did not work'}
		text={page.error?.message}
		state="error"
		action={page.status >= 500
			? { label: 'Try again', icon: 'refresh-cw', onclick: retry, busy: retrying }
			: { label: 'Go home', icon: 'house', href: '/' }}
	/>
</Page>
