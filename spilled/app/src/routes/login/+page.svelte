<script lang="ts">
	import { onMount } from 'svelte';
	import { actions, ApiError, type Account } from '#lib/api/index.ts';
	import { signedIn } from '#lib/app.svelte.ts';
	import { passkeyMessage, PasskeySignIn, passkeysSupported } from '#lib/auth/passkey.ts';

	let { data } = $props();
	let busy = $state(false);
	let problem = $state('');
	let passkeys = $state(false);
	const passkey = new PasskeySignIn();

	onMount(() => {
		passkeys = passkeysSupported();
		passkey.prepare();
	});

	async function run(signIn: () => Promise<Account>, explain: (cause: unknown) => string) {
		if (busy) return;
		busy = true;
		problem = '';
		try {
			await signedIn(await signIn(), data.next);
		} catch (cause) {
			problem = explain(cause);
		} finally {
			busy = false;
		}
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		// Read the form itself: password managers on iPhone don't always send input events.
		const form = new FormData(event.currentTarget as HTMLFormElement);
		const login = String(form.get('username') ?? '').trim().toLowerCase();
		const password = String(form.get('password') ?? '');
		if (!login) return (problem = 'Enter your username.');
		if (!password) return (problem = 'Enter your password.');
		void run(
			() => actions.login(login, password),
			(cause) =>
				cause instanceof ApiError && cause.status === 401
					? "That username and password don't match an account."
					: (cause as Error).message
		);
	}
</script>

<svelte:head><title>Sign in · Spilled Cinema</title></svelte:head>
<main>
	<h1>Sign in</h1>
	<!-- Without scripts, a password must never end up in the address. -->
	<form method="post" onsubmit={submit}>
		<label>
			Username
			<input
				name="username"
				type="text"
				autocomplete="username webauthn"
				autocapitalize="none"
				autocorrect="off"
				spellcheck="false"
				enterkeyhint="next"
				required
			/>
		</label>
		<p>For a private server: username.servername</p>
		<label>
			Password
			<input
				name="password"
				type="password"
				autocomplete="current-password"
				enterkeyhint="go"
				required
			/>
		</label>
		<button disabled={busy}>Sign in</button>
	</form>
	{#if passkeys}
		<button
			type="button"
			disabled={busy}
			onpointerdown={() => passkey.prepare()}
			onclick={() => run(() => passkey.signIn(), passkeyMessage)}>Sign in with a passkey</button
		>
	{/if}
	{#if problem}<p role="alert">{problem}</p>{/if}
</main>

<style>
	/* Below 16px an iPhone zooms the page when the field gets focus. */
	input {
		font-size: 16px;
	}
</style>
