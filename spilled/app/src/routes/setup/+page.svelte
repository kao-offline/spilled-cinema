<script lang="ts">
	import { actions } from '#lib/api/index.ts';
	import { signedIn } from '#lib/app.svelte.ts';

	let busy = $state(false);
	let problem = $state('');

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		const form = new FormData(event.currentTarget as HTMLFormElement);
		const text = (name: string) => String(form.get(name) ?? '');
		busy = true;
		problem = '';
		try {
			const login = text('username').trim().toLowerCase();
			const account = await actions.setup(login, text('password'), text('name').trim() || login);
			await signedIn(account, '/');
		} catch (cause) {
			problem = (cause as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>Set up · Spilled Cinema</title></svelte:head>
<main>
	<h1>Set up this server</h1>
	<p>The first account owns the server.</p>
	<form method="post" onsubmit={submit}>
		<label>Your name <input name="name" autocomplete="name" /></label>
		<label>
			Username
			<input
				name="username"
				autocomplete="username"
				autocapitalize="none"
				spellcheck="false"
				minlength="2"
				maxlength="40"
				required
			/>
		</label>
		<label>
			Password
			<input name="password" type="password" autocomplete="new-password" minlength="8" required />
		</label>
		<button disabled={busy}>Create account</button>
	</form>
	{#if problem}<p role="alert">{problem}</p>{/if}
</main>

<style>
	input {
		font-size: 16px;
	}
</style>
