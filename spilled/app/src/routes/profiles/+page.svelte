<script lang="ts">
	import { goto } from '$app/navigation';
	import { actions, tabCache, type Profile } from '#lib/api/index.ts';
	import { chooseProfile, notices } from '#lib/app.svelte.ts';
	import Field from '#lib/ui/Field.svelte';
	import Form from '#lib/ui/Form.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import ListItem from '#lib/ui/ListItem.svelte';
	import Menu from '#lib/ui/Menu.svelte';
	import Page from '#lib/ui/Page.svelte';
	import Panel from '#lib/ui/Panel.svelte';
	import Problem from '#lib/ui/Problem.svelte';

	let { data } = $props();
	const profiles = $derived(data.profiles.data);
	/** The one about to be deleted, with everything saved in it. */
	let leaving = $state.raw<Profile>();

	function pick(profile: Profile) {
		chooseProfile(profile);
		void goto('/');
	}
	const refresh = () => tabCache().refresh(data.profiles, { persist: true });
	async function add(values: FormData, form: HTMLFormElement) {
		await actions.createProfile(String(values.get('name') ?? '').trim());
		form.reset();
		await refresh();
	}
	async function remove(profile: Profile) {
		try {
			await actions.deleteProfile(profile.id);
			await refresh();
		} catch (cause) {
			notices.show((cause as Error).message);
		}
	}
</script>

<Page title="Who is watching?" tab="Profiles" kind="narrow">
	<Problem query={data.profiles} />
	{#if profiles}
		<Panel>
			{#each profiles as profile (profile.id)}
				<ListItem icon="user" label={profile.name} onclick={() => pick(profile)}>
					{#snippet beside()}
						{#if profiles.length > 1}
							<IconButton flat size="small" icon="trash-2" label={`Delete ${profile.name}`} onclick={() => (leaving = profile)} />
						{/if}
					{/snippet}
				</ListItem>
			{/each}
		</Panel>
	{/if}
	<Form flat kind="glass" title="New profile" submit="Add" onsubmit={add}>
		<Field flat label="Name" name="name" maxlength={40} autocomplete="off" required />
	</Form>
</Page>

{#if leaving}
	{const profile = $derived(leaving)}
	<Menu
		title={`Delete ${profile.name}?`}
		groups={[
			[
				{ icon: 'trash-2', label: 'Delete it and its vault', onselect: () => void remove(profile) },
				{ icon: 'x', label: 'Keep it' }
			]
		]}
		onclose={() => (leaving = undefined)}
	/>
{/if}
