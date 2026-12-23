<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import { page, updated } from '$app/state';
	import { onMount } from 'svelte';
	import { markHydrated } from '#lib/api/load.ts';
	import { tabCache } from '#lib/api/index.ts';
	import { placesToWatch } from '#lib/api/format.ts';
	import { notices, openVault } from '#lib/app.svelte.ts';
	import { gate } from '#lib/auth/gate.ts';
	import { prefetchOnIntent } from '#lib/prefetch.ts';

	let { data, children } = $props();
	const session = $derived(data.session.data);
	const watching = $derived(/^\/(watch|file|device)\//.test(page.url.pathname));
	const bare = $derived(watching || page.url.pathname.startsWith('/lab/'));

	onMount(() => {
		markHydrated();
		// The tests and the speed check wait for this.
		performance.mark('spilled:ready');
		const cache = tabCache();
		cache.tidy();

		// The session ended, or the server went private: ask who is there and act on it.
		let checking = false;
		cache.onunauthorized = async (error) => {
			if (checking || !(error.login || error.setup)) return;
			checking = true;
			await cache.refresh(data.session, { persist: true });
			checking = false;
			const next = gate(data.session.data, new URL(location.href));
			if (next) await goto(next);
		};
		void data.session.ready.then(() => data.session.data && openVault(data.session.data));

		// A page restored or left in the background may never get another chance to save.
		const leave = () => void data.vault.flush({ leaving: true });
		const visibility = () => {
			if (document.visibilityState === 'hidden') leave();
			else void data.vault.refresh();
		};
		const online = () => data.vault.retryNow();
		addEventListener('pagehide', leave);
		addEventListener('online', online);
		document.addEventListener('visibilitychange', visibility);

		if (localStorage.getItem('spilled-remote')) {
			void import('#lib/remote/receiver.ts').then(({ listenToRemote, pairedToken }) => {
				const token = pairedToken();
				if (token) listenToRemote(token);
			});
		}
		const stopPrefetch = prefetchOnIntent();
		return () => {
			stopPrefetch();
			removeEventListener('pagehide', leave);
			removeEventListener('online', online);
			document.removeEventListener('visibilitychange', visibility);
		};
	});

	// A new version is out. Switching screens is when a full load goes unnoticed, except
	// on the way to the player, which would lose its sound and fullscreen.
	beforeNavigate(({ to, type, willUnload, cancel }) => {
		if (!updated.current || willUnload || type === 'popstate' || !to?.url || watching) return;
		cancel();
		location.href = to.url.href;
	});
</script>

{#if !bare}
	<header>
		<nav aria-label="Main">
			<a href="/">Home</a>
			{#each placesToWatch(data.providers?.data) as provider (provider.id)}
				<a href={`/source/${provider.id}`}>{provider.label}</a>
			{/each}
			<a href="/explore">Explore</a>
			<a href="/library">Vault</a>
			<a href="/favorites">Favorites</a>
			<a href="/downloads">Downloads</a>
			<a href="/search">Search</a>
			<a href="/settings">Settings</a>
			{#if session?.account}
				<a href="/profiles">Profiles</a>
			{:else if session}
				<a href="/login">Sign in</a>
			{/if}
		</nav>
	</header>
{/if}

{@render children()}

<div role="status" aria-live="polite">{notices.current?.text ?? ''}</div>

<style>
	/* Below 16px an iPhone zooms the page when a field gets focus. */
	:global(input, select, textarea) {
		font-size: 16px;
	}
	/* The size attributes only reserve the right shape. */
	:global(img) {
		max-width: 100%;
		height: auto;
	}
</style>
