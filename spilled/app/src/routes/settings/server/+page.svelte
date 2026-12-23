<script lang="ts">
	import { actions, tabCache, type Capabilities } from '#lib/api/index.ts';
	import { notices } from '#lib/app.svelte.ts';
	import Field from '#lib/ui/Field.svelte';
	import Form from '#lib/ui/Form.svelte';
	import ListItem from '#lib/ui/ListItem.svelte';
	import OwnersOnly from '#lib/ui/OwnersOnly.svelte';
	import Page from '#lib/ui/Page.svelte';
	import Panel from '#lib/ui/Panel.svelte';
	import Problem from '#lib/ui/Problem.svelte';

	let { data } = $props();
	const node = $derived(data.settings?.data);
	const CAPABILITIES: { id: keyof Capabilities; label: string }[] = [
		{ id: 'search', label: 'Search' },
		{ id: 'stream', label: 'Watch' },
		{ id: 'library', label: 'Downloads' },
		{ id: 'relay', label: 'Relay to other servers' }
	];
	let open = $derived(node?.mode === 'public');
	let allowed = $derived<Capabilities>(node?.capabilities ?? { search: false, stream: false, library: false, relay: false });

	async function save(values: FormData) {
		const text = (name: string) => String(values.get(name) ?? '').trim();
		await actions.saveSettings({
			name: text('name'),
			mode: open ? 'public' : 'private',
			capabilities: allowed,
			publicUrl: text('url') || null,
			network: text('network').toLowerCase() || null
		});
		await tabCache().refresh(data.settings!);
		await tabCache().refresh(data.session, { persist: true });
		notices.show('Saved.');
	}
</script>

<Page title="Spilled Server" kind="narrow">
	{#if data.settings}
		<Problem query={data.settings} title="The settings didn't load" />
		{#if node}
			<Form flat submit="Save" onsubmit={save}>
				<Field flat label="Name" name="name" value={node.name} hint="The name of this server" required />
				<Field
					flat
					label="Server name for signing in"
					name="network"
					value={node.network ?? ''}
					autocapitalize="none"
					hint="People sign in with username.servername"
				/>
				<Field flat label="Public address" name="url" type="url" value={node.publicUrl ?? ''} hint="Where it is on the internet" />
				<Panel>
					<ListItem label="Anyone can browse" checked={open} onchange={(on) => (open = on)} />
					{#each CAPABILITIES as { id, label } (id)}
						<ListItem {label} checked={allowed[id]} onchange={(on) => (allowed = { ...allowed, [id]: on })} />
					{/each}
				</Panel>
			</Form>
		{/if}
	{:else}
		<OwnersOnly />
	{/if}
</Page>
