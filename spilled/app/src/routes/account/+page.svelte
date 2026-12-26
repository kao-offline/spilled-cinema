<script lang="ts">
	import { onMount } from 'svelte';
	import { bytes, count } from '#lib/api/format.ts';
	import { reads } from '#lib/api/index.ts';
	import { signOut } from '#lib/app.svelte.ts';
	import { deviceFiles } from '#lib/offline/files.svelte.ts';
	import { getProfileId } from '#lib/prefs.ts';
	import ListItem from '#lib/ui/ListItem.svelte';
	import Page from '#lib/ui/Page.svelte';
	import Panel from '#lib/ui/Panel.svelte';
	import Person from '#lib/ui/Person.svelte';

	let { data } = $props();
	const account = $derived(data.session.data?.account);
	const owner = $derived(account?.role === 'owner');

	/** Whose vault this is. */
	let profile = $state<string>();
	const size = $derived(deviceFiles.list.reduce((sum, file) => sum + file.received, 0));
	onMount(async () => {
		void deviceFiles.open();
		if (!data.session.data?.account) return;
		const profiles = reads().profiles();
		await profiles.ready;
		profile = profiles.data?.find((p) => p.id === getProfileId())?.name;
	});
	let leaving = $state(false);
</script>

<Page title="Account">
	{#if account}
		<Person name={profile ?? account.displayName} link={{ label: 'Manage profile', href: '/profiles' }} />
	{:else}
		<Person name="Guest" link={{ label: 'Sign in', href: '/login' }} />
	{/if}
	<Panel title="Your library">
		<ListItem icon="heart" label="Favorites" href="/favorites" value={count(data.vault.favorites.length, 'title')} />
		<ListItem icon="download" label="Downloads" href="/downloads" value={size ? bytes(size) : undefined} />
		<ListItem icon="history" label="Watch history" href="/history" />
		<ListItem icon="settings" label="Settings" href="/settings" />
	</Panel>
	<Panel title="Connections">
		{#if account}
			<ListItem icon="tv" label="Connect a TV" href="/connect" />
			<ListItem icon="smartphone" label="Phone remote" href="/control" />
		{/if}
		<ListItem
			icon="hard-drive"
			label="Spilled Server"
			value={data.session.error ? 'Offline' : 'Online'}
			href={owner ? '/settings/server' : undefined}
		/>
	</Panel>
	<Panel title="Account">
		{#if account}<ListItem icon="lock" label="Security" href="/settings/security" />{/if}
		{#if owner}<ListItem icon="users" label="People on this server" href="/settings/accounts" />{/if}
		<ListItem icon="circle-question-mark" label="Help" href="/support" />
		{#if account}
			<ListItem
				icon="log-out"
				label="Sign out"
				busy={leaving}
				onclick={() => {
					leaving = true;
					void signOut().finally(() => (leaving = false));
				}}
			/>
		{:else}
			<ListItem icon="log-in" label="Sign in" href="/login" />
		{/if}
	</Panel>
</Page>
