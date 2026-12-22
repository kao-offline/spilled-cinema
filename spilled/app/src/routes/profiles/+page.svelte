<script lang="ts">
	import { goto } from '$app/navigation';
	import { actions, tabCache, type Profile } from '#lib/api/index.ts';
	import { chooseProfile } from '#lib/app.svelte.ts';
	import QueryState from '#lib/ui/QueryState.svelte';

	let { data } = $props();
	let name = $state('');
	let problem = $state('');

	function pick(profile: Profile) {
		chooseProfile(profile);
		void goto('/');
	}
	async function change(action: () => Promise<unknown>) {
		problem = '';
		try {
			await action();
			await tabCache().refresh(data.profiles, { persist: true });
		} catch (cause) {
			problem = (cause as Error).message;
		}
	}
	function add(event: SubmitEvent) {
		event.preventDefault();
		void change(async () => {
			await actions.createProfile(name.trim());
			name = '';
		});
	}
</script>

<svelte:head><title>Profiles · Spilled Cinema</title></svelte:head>
<main>
	<h1>Who is watching?</h1>
	<QueryState query={data.profiles} />
	<ul>
		{#each data.profiles.data ?? [] as profile (profile.id)}
			<li>
				<button type="button" onclick={() => pick(profile)}>{profile.name}</button>
				{#if (data.profiles.data?.length ?? 0) > 1}
					<button type="button" onclick={() => change(() => actions.deleteProfile(profile.id))}>
						Delete {profile.name}
					</button>
				{/if}
			</li>
		{/each}
	</ul>
	<form onsubmit={add}>
		<label>New profile <input bind:value={name} maxlength="40" required /></label>
		<button>Add</button>
	</form>
	{#if problem}<p role="alert">{problem}</p>{/if}
</main>

<style>
	input {
		font-size: 16px;
	}
</style>
