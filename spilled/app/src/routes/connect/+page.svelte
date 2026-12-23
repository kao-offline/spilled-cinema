<script lang="ts">
	import { onMount } from 'svelte';
	import type { RemoteSession } from '#lib/api/index.ts';
	import { pairScreen } from '#lib/remote/receiver.ts';
	import Button from '#lib/ui/Button.svelte';
	import Code from '#lib/ui/Code.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';

	let session = $state.raw<RemoteSession>();
	let problem = $state('');
	let busy = $state(true);

	async function pair(fresh = false) {
		busy = true;
		problem = '';
		try {
			session = await pairScreen({ fresh });
		} catch (cause) {
			problem = (cause as Error).message;
		}
		busy = false;
	}
	onMount(() => void pair());
</script>

<Page
	title="Connect a TV"
	note="Open this page on the TV and scan the code with your phone. The phone is then its remote. A phone signed in to the same account needs no code: choose Phone remote there."
	kind="form"
>
	{#if problem}
		<PageState
			alert
			title="That didn't work"
			text={problem}
			action={{ label: 'Try again', icon: 'refresh-cw', onclick: () => pair(), busy }}
		/>
	{:else}
		<Code url={session?.url} image={session && `/api/remote/qr.svg?token=${encodeURIComponent(session.token)}`} />
		<Button size="wide" {busy} onclick={() => pair(true)}>New code</Button>
	{/if}
</Page>
