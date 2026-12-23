<script lang="ts">
	import { page } from '$app/state';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';

	const missing = $derived(page.status === 404);
</script>

<Page title={missing ? 'This page does not exist' : 'Something went wrong'} kind="narrow">
	<PageState
		title={missing ? 'Nothing is here' : 'That did not work'}
		text={page.error?.message}
		state="error"
		action={{ label: 'Go home', icon: 'house', href: '/' }}
	/>
</Page>
