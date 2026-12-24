<script lang="ts">
	import { goto } from '$app/navigation';
	import { titleHref } from '#lib/api/format.ts';
	import { actions, tabCache, type ArtworkChoice } from '#lib/api/index.ts';
	import { notices } from '#lib/app.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import Buttons from '#lib/ui/Buttons.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import PictureChoice from '#lib/ui/PictureChoice.svelte';
	import Problem from '#lib/ui/Problem.svelte';
	import Tabs from '#lib/ui/Tabs.svelte';

	let { data } = $props();
	type Kind = 'banner' | 'backdrop' | 'logo' | 'poster';
	const TABS: { id: Kind; label: string }[] = $derived([
		{ id: 'backdrop', label: 'Backdrop' },
		...(data.artwork.data?.banners ? [{ id: 'banner' as const, label: 'Banner' }] : []),
		{ id: 'logo', label: 'Logo' },
		{ id: 'poster', label: 'Poster' }
	]);
	let kind = $state<Kind>('backdrop');
	let chosen = $state<ArtworkChoice>({});
	let busy = $state<'save' | 'reset'>();
	const meta = $derived(data.title.data?.meta);
	const options = $derived(data.artwork.data?.[`${kind}s`]);
	const changed = $derived(Object.keys(chosen).length > 0);

	/** The same picture in another size has the same name. */
	const name = (url: string | null | undefined) => url?.split('/').at(-1);
	const selected = $derived(
		chosen[kind] ?? options?.find((option) => name(option.url) === name(meta?.[kind]))?.url
	);

	async function send(choice: ArtworkChoice, what: 'save' | 'reset') {
		busy = what;
		try {
			await actions.chooseArtwork(data.ref, choice);
			await tabCache().refresh(data.title, { persist: true });
			// A saved title has pictures of its own.
			if (data.title.data) data.vault.redress(data.title.data);
			notices.show(what === 'save' ? 'Artwork saved.' : 'Back to the usual artwork.');
			await goto(titleHref(data.ref), { replace: true });
		} catch (cause) {
			notices.show((cause as Error).message);
		} finally {
			busy = undefined;
		}
	}
</script>

<Page title="Choose artwork" note={data.title.data?.title} art={chosen.backdrop ?? meta?.backdrop}>
	<Tabs label="Kind of artwork" tabs={TABS} selected={kind} onselect={(id) => (kind = id as Kind)} />
	<Problem query={data.artwork} title="The pictures didn't load" />
	{#if options?.length === 0}
		<PageState title="There are no others" text="Nobody has shared another one for this title yet." state="empty" />
	{:else if options || !data.artwork.error}
		<PictureChoice
			label={TABS.find(({ id }) => id === kind)!.label}
			{kind}
			options={options?.map(({ url, thumb }) => ({ id: url, image: thumb }))}
			{selected}
			onselect={(url) => (chosen = { ...chosen, [kind]: url })}
		/>
	{/if}
	<Buttons>
		<Button kind="primary" size="main" disabled={!changed} busy={busy === 'save'} onclick={() => send(chosen, 'save')}>
			Save artwork
		</Button>
		<Button flat busy={busy === 'reset'} onclick={() => send({ reset: true }, 'reset')}>Reset</Button>
	</Buttons>
</Page>
