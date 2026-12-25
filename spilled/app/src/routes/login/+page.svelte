<script lang="ts">
	import { onMount } from 'svelte';
	import { actions, ApiError } from '#lib/api/index.ts';
	import { signedIn } from '#lib/app.svelte.ts';
	import { passkeyMessage, PasskeySignIn, passkeysSupported } from '#lib/auth/passkey.ts';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Form from '#lib/ui/Form.svelte';
	import Page from '#lib/ui/Page.svelte';
	import { rememberedWall } from '#lib/wall.ts';
	import Wall from '#lib/ui/Wall.svelte';

	let { data } = $props();
	let passkeys = $state(false);
	let form = $state<Form>();
	let username = $state('');
	/** The pictures of whoever signed in here before, as soon as their name is there. */
	const own = $derived(rememberedWall(username));
	const passkey = new PasskeySignIn();

	onMount(() => {
		passkeys = passkeysSupported();
		passkey.prepare();
	});

	async function submit(values: FormData) {
		const login = String(values.get('username') ?? '').trim().toLowerCase();
		const password = String(values.get('password') ?? '');
		if (!login) throw new Error('Enter your username.');
		if (!password) throw new Error('Enter your password.');
		await signedIn(await actions.login(login, password), data.next);
	}
	const explain = (cause: unknown) =>
		cause instanceof ApiError && cause.status === 401
			? "That username and password don't match an account."
			: (cause as Error).message;
</script>

<Page title="Welcome back" tab="Sign in" note="Sign in to sync your library and progress." kind="side">
	{#snippet behind()}<Wall titles={own ?? data.wall.data ?? []} />{/snippet}
	<Form bind:this={form} submit="Sign in" onsubmit={submit} {explain}>
		<Field
			label="Username"
			icon="user"
			hint="For a private server: username.servername"
			name="username"
			bind:value={username}
			type="text"
			autocomplete="username webauthn"
			autocapitalize="none"
			autocorrect="off"
			spellcheck="false"
			enterkeyhint="next"
			required
		/>
		<Field
			label="Password"
			icon="lock"
			name="password"
			type="password"
			autocomplete="current-password"
			enterkeyhint="go"
			required
		/>
		{#snippet more(busy)}
			{#if passkeys}
				<Button
					size="wide"
					icon="key-round"
					disabled={busy}
					onpointerdown={() => passkey.prepare()}
					onclick={() => form?.run(async () => signedIn(await passkey.signIn(), data.next), passkeyMessage)}
				>
					Sign in with a passkey
				</Button>
			{/if}
		{/snippet}
	</Form>
</Page>
