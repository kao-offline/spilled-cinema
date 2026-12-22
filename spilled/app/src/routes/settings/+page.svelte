<script lang="ts">
	import { actions, tabCache, type Capabilities, type RemoteSession } from '#lib/api/index.ts';
	import { notices, signOut } from '#lib/app.svelte.ts';
	import { addPasskey, deviceLabel, passkeyMessage } from '#lib/auth/passkey.ts';
	import QueryState from '#lib/ui/QueryState.svelte';

	let { data } = $props();
	const account = $derived(data.session.data?.account);
	const node = $derived(data.settings?.data);
	const CAPABILITIES: { id: keyof Capabilities; label: string }[] = [
		{ id: 'search', label: 'Search' },
		{ id: 'stream', label: 'Watch' },
		{ id: 'library', label: 'Downloads' },
		{ id: 'relay', label: 'Relay to other servers' }
	];
	let remote = $state.raw<RemoteSession>();

	/** Runs a change and says how it went. */
	async function run(action: () => Promise<unknown>, done: string, explain = (c: unknown) => (c as Error).message) {
		try {
			await action();
			notices.show(done);
		} catch (cause) {
			notices.show(explain(cause));
		}
	}
	const form = (handler: (values: FormData, form: HTMLFormElement) => void) => (event: SubmitEvent) => {
		event.preventDefault();
		const element = event.currentTarget as HTMLFormElement;
		handler(new FormData(element), element);
	};
	const text = (values: FormData, name: string) => String(values.get(name) ?? '');

	const refreshPasskeys = () => data.passkeys && tabCache().refresh(data.passkeys);
	const createPasskey = () =>
		run(
			async () => {
				await addPasskey(deviceLabel());
				await refreshPasskeys();
			},
			'Passkey added.',
			passkeyMessage
		);
	const removePasskey = (id: string) =>
		run(async () => {
			await actions.removePasskey(id);
			await refreshPasskeys();
		}, 'Passkey removed.');
	const changePassword = form((values, element) =>
		run(async () => {
			await actions.changePassword(text(values, 'new'), text(values, 'current') || undefined);
			element.reset();
		}, 'Password changed.')
	);
	const refreshAccounts = () => data.accounts && tabCache().refresh(data.accounts);
	const createAccount = form((values, element) =>
		run(async () => {
			await actions.createAccount({
				login: text(values, 'login').trim().toLowerCase(),
				password: text(values, 'password'),
				displayName: text(values, 'name').trim() || undefined,
				owner: values.has('owner')
			});
			element.reset();
			await refreshAccounts();
		}, 'Account created.')
	);
	const saveNode = form((values) =>
		run(async () => {
			await actions.saveSettings({
				name: text(values, 'name').trim(),
				mode: values.has('public') ? 'public' : 'private',
				capabilities: {
					search: values.has('search'),
					stream: values.has('stream'),
					library: values.has('library'),
					relay: values.has('relay')
				},
				publicUrl: text(values, 'url').trim() || null,
				network: text(values, 'network').trim().toLowerCase() || null
			});
			await tabCache().refresh(data.settings!);
			await tabCache().refresh(data.session, { persist: true });
		}, 'Saved.')
	);
	const updateAccount = (id: string, change: Parameters<typeof actions.updateAccount>[1]) =>
		run(async () => {
			await actions.updateAccount(id, change);
			await refreshAccounts();
		}, 'Saved.');
	const deleteAccount = (id: string) =>
		run(async () => {
			await actions.deleteAccount(id);
			await refreshAccounts();
		}, 'Account deleted.');

	const pair = () =>
		run(async () => {
			const response = await fetch('/api/remote/session?fresh=1', { method: 'POST' });
			if (!response.ok) throw new Error('This server has no remote control.');
			remote = (await response.json()) as RemoteSession;
			const { listenToRemote, rememberToken } = await import('#lib/remote/receiver.ts');
			rememberToken(remote.token);
			listenToRemote(remote.token);
		}, 'Scan the code with your phone.');
</script>

<svelte:head><title>Settings · Spilled Cinema</title></svelte:head>
<main>
	<h1>Settings</h1>
	{#if account}
		<section>
			<h2>{account.displayName}</h2>
			<button type="button" onclick={signOut}>Sign out</button>
			<h3>Passkeys</h3>
			<ul>
				{#each data.passkeys?.data ?? [] as passkey (passkey.id)}
					<li>
						{passkey.label}
						<button type="button" onclick={() => removePasskey(passkey.id)}>Remove</button>
					</li>
				{/each}
			</ul>
			<button type="button" onclick={createPasskey}>Add a passkey</button>
			<form onsubmit={changePassword}>
				<input type="hidden" name="username" autocomplete="username" value={account.login} />
				{#if account.hasPassword}
					<label>
						Current password
						<input name="current" type="password" autocomplete="current-password" required />
					</label>
				{/if}
				<label>
					New password
					<input name="new" type="password" autocomplete="new-password" minlength="8" required />
				</label>
				<button>Change password</button>
			</form>
		</section>
	{:else}
		<p><a href="/login">Sign in</a></p>
	{/if}

	<section>
		<h2>Phone remote</h2>
		<button type="button" onclick={pair}>Pair a phone</button>
		{#if remote}
			<img src={`/api/remote/qr.svg?token=${encodeURIComponent(remote.token)}`} alt="Code to scan" width="240" height="240" />
			<p>{remote.url}</p>
		{/if}
	</section>

	{#if data.accounts}
		<section>
			<h2>Accounts</h2>
			<QueryState query={data.accounts} />
			<ul>
				{#each data.accounts.data ?? [] as a (a.id)}
					<li>
						{a.displayName} ({a.login}, {a.role}{a.disabled ? ', disabled' : ''})
						{#if a.id !== account?.id}
							<button type="button" onclick={() => updateAccount(a.id, { disabled: !a.disabled })}>
								{a.disabled ? 'Enable' : 'Disable'}
							</button>
							<button type="button" onclick={() => updateAccount(a.id, { owner: a.role !== 'owner' })}>
								{a.role === 'owner' ? 'Make member' : 'Make owner'}
							</button>
							<button type="button" onclick={() => deleteAccount(a.id)}>Delete</button>
						{/if}
					</li>
				{/each}
			</ul>
			<form onsubmit={createAccount}>
				<label>Name <input name="name" autocomplete="off" /></label>
				<label>
					Username
					<input name="login" autocomplete="off" autocapitalize="none" minlength="2" maxlength="40" required />
				</label>
				<label>
					Password
					<input name="password" type="password" autocomplete="new-password" minlength="8" required />
				</label>
				<label><input name="owner" type="checkbox" /> Owner</label>
				<button>Create account</button>
			</form>
		</section>
	{/if}

	{#if data.settings}
		<section>
			<h2>This server</h2>
			<QueryState query={data.settings} />
			{#if node}
				<form onsubmit={saveNode}>
					<label>Name <input name="name" value={node.name} required /></label>
					<label>Server name for signing in <input name="network" value={node.network ?? ''} autocapitalize="none" /></label>
					<label>Public address <input name="url" type="url" value={node.publicUrl ?? ''} /></label>
					<label><input name="public" type="checkbox" checked={node.mode === 'public'} /> Anyone can browse</label>
					{#each CAPABILITIES as { id, label } (id)}
						<label><input name={id} type="checkbox" checked={node.capabilities[id]} /> {label}</label>
					{/each}
					<button>Save</button>
				</form>
			{/if}
		</section>
	{/if}

	<p><a href="/support">Help</a> {data.status.data ? `Version ${data.status.data.version}` : ''}</p>
</main>
