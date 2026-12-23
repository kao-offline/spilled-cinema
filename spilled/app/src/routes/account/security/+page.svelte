<script lang="ts">
	import { actions, tabCache } from '#lib/api/index.ts';
	import { attempt, notices } from '#lib/app.svelte.ts';
	import { addPasskey, deviceLabel, passkeyMessage } from '#lib/auth/passkey.ts';
	import Field from '#lib/ui/Field.svelte';
	import Form from '#lib/ui/Form.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import ListItem from '#lib/ui/ListItem.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Panel from '#lib/ui/Panel.svelte';
	import Problem from '#lib/ui/Problem.svelte';

	let { data } = $props();
	const account = $derived(data.session.data?.account);
	let adding = $state(false);

	const refresh = async () => data.passkeys && tabCache().refresh(data.passkeys);
	async function add() {
		adding = true;
		await attempt(
			async () => {
				await addPasskey(deviceLabel());
				await refresh();
			},
			'Passkey added.',
			passkeyMessage
		);
		adding = false;
	}
	const remove = (id: string) =>
		attempt(async () => {
			await actions.removePasskey(id);
			await refresh();
		}, 'Passkey removed.');
	async function changePassword(values: FormData, form: HTMLFormElement) {
		const text = (name: string) => String(values.get(name) ?? '');
		await actions.changePassword(text('new'), text('current') || undefined);
		form.reset();
		notices.show('Password changed.');
	}
</script>

<Page title="Security" kind="narrow">
	{#if account}
		<Problem query={data.passkeys} title="Your passkeys didn't load" />
		<Panel title="Passkeys" note="A passkey signs you in with your face, finger or the code of this device.">
			{#each data.passkeys?.data ?? [] as passkey (passkey.id)}
				<ListItem icon="key-round" label={passkey.label}>
					{#snippet beside()}
						<IconButton flat size="small" icon="trash-2" label={`Remove ${passkey.label}`} onclick={() => remove(passkey.id)} />
					{/snippet}
				</ListItem>
			{/each}
			<ListItem icon="plus" label="Add a passkey" onclick={add} busy={adding} />
		</Panel>
		<Form flat kind="glass" title="Password" submit="Change password" onsubmit={changePassword}>
			<input type="hidden" name="username" autocomplete="username" value={account.login} />
			{#if account.hasPassword}
				<Field flat label="Current password" icon="lock" name="current" type="password" autocomplete="current-password" required />
			{/if}
			<Field
				flat
				label="New password"
				icon="lock"
				hint="At least 8 characters."
				name="new"
				type="password"
				autocomplete="new-password"
				minlength={8}
				required
			/>
		</Form>
	{:else}
		<PageState title="You are not signed in" action={{ label: 'Sign in', icon: 'log-in', href: '/login' }} />
	{/if}
</Page>
