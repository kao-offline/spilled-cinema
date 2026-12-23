<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { actions } from '#lib/api/index.ts';
	import type { RemoteAction, RemoteState } from '#lib/remote/receiver.ts';
	import Actions from '#lib/ui/Actions.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Pad from '#lib/ui/Pad.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';

	let token = $state<string>();
	let problem = $state('');
	/** Whether a screen heard the last press. */
	let heard = $state<boolean>();
	let playing = $state.raw<RemoteState | null>(null);

	onMount(() => {
		let events: EventSource | undefined;
		let gone = false;
		void (async () => {
			try {
				token = (await actions.pairRemote()).token;
				if (gone) return;
				events = new EventSource(`/api/remote/watch?token=${encodeURIComponent(token)}`);
				events.addEventListener('state', (event) => {
					playing = JSON.parse((event as MessageEvent<string>).data) as RemoteState | null;
				});
			} catch (cause) {
				problem = (cause as Error).message;
			}
		})();
		return () => {
			gone = true;
			events?.close();
		};
	});

	async function press(action: RemoteAction) {
		if (!token) return;
		navigator.vibrate?.(8);
		try {
			heard = (await actions.remoteAction(token, action))?.delivered ?? true;
		} catch {
			heard = false;
		}
	}
	const note = $derived.by(() => {
		if (!token) return 'Connecting…';
		if (heard === false) return 'No TV is listening. Open Spilled on it, with TV mode on.';
		return [playing?.title ?? 'Your TV', playing?.episode || 'Connected'].join(' · ');
	});
</script>

<Page title="Remote control" {note} kind="pad">
	{#if problem}
		<PageState
			alert
			title="The remote isn't available"
			text={problem}
			action={{ label: 'Sign in', href: '/login?next=/control' }}
		/>
	{:else}
		<Pad onpress={press} />
		<Actions
			size="player"
			label="Playback"
			actions={[
				{ icon: 'arrow-left', label: 'Back on the TV', onclick: () => void press('back') },
				{
					icon: playing && !playing.playing ? 'play' : 'pause',
					label: 'Play or pause',
					onclick: () => void press('playPause')
				},
				{ icon: 'volume-2', label: 'Mute', onclick: () => void press('mute') },
				{ icon: 'captions', label: 'Subtitles', onclick: () => void press('captions') }
			]}
		/>
		<Button size="wide" onclick={() => goto('/account')}>Disconnect</Button>
	{/if}
</Page>
