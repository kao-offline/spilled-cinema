<script lang="ts">
	import { actions, tabCache, type Account } from '#lib/api/index.ts';
	import { attempt, notices } from '#lib/app.svelte.ts';
	import Field from '#lib/ui/Field.svelte';
	import Form from '#lib/ui/Form.svelte';
	import ListItem from '#lib/ui/ListItem.svelte';
	import Menu from '#lib/ui/Menu.svelte';
	import OwnersOnly from '#lib/ui/OwnersOnly.svelte';
	import Page from '#lib/ui/Page.svelte';
	import Panel from '#lib/ui/Panel.svelte';
	import Problem from '#lib/ui/Problem.svelte';

	let { data } = $props();
	const me = $derived(data.session.data?.account?.id);
	let owner = $state(false);
	let chosen = $state.raw<Account>();

	const refresh = async () => data.accounts && tabCache().refresh(data.accounts);
	async function create(values: FormData, form: HTMLFormElement) {
		const text = (name: string) => String(values.get(name) ?? '');
		await actions.createAccount({
			login: text('login').trim().toLowerCase(),
			password: text('password'),
			displayName: text('name').trim() || undefined,
			owner
		});
		form.reset();
		owner = false;
		await refresh();
		notices.show('Account created.');
	}
	const update = (id: string, change: Parameters<typeof actions.updateAccount>[1]) =>
		attempt(async () => {
			await actions.updateAccount(id, change);
			await refresh();
		}, 'Saved.');
	const remove = (id: string) =>
		attempt(async () => {
			await actions.deleteAccount(id);
			await refresh();
		}, 'Account deleted.');
	const about = (a: Account) =>
		[a.login, a.role === 'owner' ? 'Owner' : 'Member', a.disabled && 'Disabled'].filter(Boolean).join(' · ');
</script>

<Page title="People" tab="Accounts" note="Everyone with an account on this server" kind="narrow">
	{#if data.accounts}
		<Problem query={data.accounts} title="The accounts didn't load" />
		{#if data.accounts.data}
			<Panel title="Accounts">
				{#each data.accounts.data as a (a.id)}
					<ListItem icon="user" label={a.displayName} note={about(a)} onclick={a.id === me ? undefined : () => (chosen = a)} />
				{/each}
			</Panel>
		{/if}
		<Form flat title="New account" submit="Create account" onsubmit={create}>
			<Field flat label="Name" name="name" autocomplete="off" />
			<Field flat label="Username" name="login" autocomplete="off" autocapitalize="none" minlength={2} maxlength={40} required />
			<Field
				flat
				label="Password"
				name="password"
				type="password"
				autocomplete="new-password"
				minlength={8}
				hint="At least 8 characters"
				required
			/>
			<Panel>
				<ListItem label="Owner" note="Can change everything on this server" checked={owner} onchange={(on) => (owner = on)} />
			</Panel>
		</Form>
	{:else}
		<OwnersOnly />
	{/if}
</Page>

{#if chosen}
	{const a = $derived(chosen)}
	<Menu
		title={a.displayName}
		groups={[
			[
				{ icon: 'lock', label: a.disabled ? 'Enable' : 'Disable', onselect: () => void update(a.id, { disabled: !a.disabled }) },
				{
					icon: 'users',
					label: a.role === 'owner' ? 'Make member' : 'Make owner',
					onselect: () => void update(a.id, { owner: a.role !== 'owner' })
				}
			],
			[{ icon: 'trash-2', label: 'Delete account', onselect: () => void remove(a.id) }]
		]}
		onclose={() => (chosen = undefined)}
	/>
{/if}
