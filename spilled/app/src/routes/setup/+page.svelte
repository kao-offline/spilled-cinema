<script lang="ts">
	import { actions } from '#lib/api/index.ts';
	import { signedIn } from '#lib/app.svelte.ts';
	import Field from '#lib/ui/Field.svelte';
	import Form from '#lib/ui/Form.svelte';
	import Page from '#lib/ui/Page.svelte';
	import Wall from '#lib/ui/Wall.svelte';

	let { data } = $props();

	async function submit(form: FormData) {
		const text = (name: string) => String(form.get(name) ?? '');
		const login = text('username').trim().toLowerCase();
		const account = await actions.setup(login, text('password'), text('name').trim() || login);
		await signedIn(account, '/');
	}
</script>

<Page title="Set up this server" tab="Set up" note="The first account owns the server." kind="side">
	{#snippet behind()}<Wall pictures={data.wall.data ?? []} />{/snippet}
	<Form submit="Create account" onsubmit={submit}>
		<Field label="Your name" icon="user" name="name" autocomplete="name" />
		<Field
			label="Username"
			icon="log-in"
			name="username"
			autocomplete="username"
			autocapitalize="none"
			spellcheck="false"
			minlength={2}
			maxlength={40}
			required
		/>
		<Field
			label="Password"
			icon="lock"
			hint="At least 8 characters."
			name="password"
			type="password"
			autocomplete="new-password"
			minlength={8}
			required
		/>
	</Form>
</Page>
