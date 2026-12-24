<script lang="ts">
	import { goto } from '$app/navigation';
	import Popup from '#lib/settings/Popup.svelte';
	import Page from '#lib/ui/Page.svelte';

	let { data, params } = $props();
</script>

<Page title="Settings" quiet />
<Popup still view={params.view} session={data.session} shown={data.shown} onclose={() => goto('/', { replace: true })} />
