<script lang="ts">
	import '#lib/design/theme.css';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { navigating, page, updated } from '$app/state';
	import { onMount } from 'svelte';
	import { markHydrated } from '#lib/api/load.ts';
	import { tabCache } from '#lib/api/index.ts';
	import { notices, openVault } from '#lib/app.svelte.ts';
	import { gate } from '#lib/auth/gate.ts';
	import { isTv } from '#lib/design/size.ts';
	import { quality } from '#lib/glass/quality.svelte.ts';
	import { animate } from '#lib/glass/spring.ts';
	import { prefetchOnIntent } from '#lib/prefetch.ts';
	import { getPref } from '#lib/prefs.ts';
	import { arrowKey, focusPage, tvDock } from '#lib/remote/tv.svelte.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import Dock from '#lib/ui/Dock.svelte';
	import { pageMenu } from '#lib/ui/menu.svelte.ts';
	import MoreMenu from '#lib/ui/MoreMenu.svelte';
	import { DOCK, dockPlace, hasLogo, sourceTabs } from '#lib/ui/navigation.ts';
	import Notice from '#lib/ui/Notice.svelte';
	import TopBar from '#lib/ui/TopBar.svelte';

	let { data, children } = $props();
	const session = $derived(data.session.data);
	const watching = $derived(/^\/(watch|file|device)\//.test(page.url.pathname));
	/** The way in: nothing to go to yet. */
	const outside = $derived(/^\/(login|setup)$/.test(page.url.pathname));
	const bare = $derived(watching || outside || page.url.pathname.startsWith('/lab/'));
	/** The dock answers a tap at once, before the page is there. */
	const going = $derived(navigating.to?.url.pathname ?? page.url.pathname);
	const path = $derived(page.url.pathname);
	const place = $derived(dockPlace(path));
	const sources = $derived(sourceTabs(data.providers?.data));

	let menu = $state(false);

	onMount(() => {
		settings.open();
		quality.forced = settings.level;
		const stopGlass = quality.start();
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

		// Slow frames while scrolling count too when glass decides how much it can do.
		let quiet = 0;
		const scrolling = () => {
			quiet = performance.now() + 150;
			animate((_, now) => now < quiet, { follows: true });
		};
		addEventListener('scroll', scrolling, { passive: true });

		// Phones control a TV of the same account, and any screen that once asked for it.
		if (settings.tv || getPref('spilled-remote')) {
			void data.session.ready.then(async () => {
				if (!data.session.data?.account) return;
				const { pairScreen } = await import('#lib/remote/receiver.ts');
				await pairScreen().catch(() => {});
			});
		}
		const keys = (event: KeyboardEvent) => isTv() && !watching && arrowKey(event);
		addEventListener('keydown', keys);
		if (isTv() && !watching) focusPage();
		const stopPrefetch = prefetchOnIntent();
		return () => {
			stopGlass();
			stopPrefetch();
			removeEventListener('keydown', keys);
			removeEventListener('scroll', scrolling);
			removeEventListener('pagehide', leave);
			removeEventListener('online', online);
			document.removeEventListener('visibilitychange', visibility);
		};
	});

	afterNavigate(() => {
		menu = false;
		if (isTv() && !watching) focusPage();
	});

	// A new version is out. Switching screens is when a full load goes unnoticed, except
	// on the way to the player, which would lose its sound and fullscreen.
	beforeNavigate(({ to, type, willUnload, cancel }) => {
		if (!updated.current || willUnload || type === 'popstate' || !to?.url || watching) return;
		cancel();
		location.href = to.url.href;
	});
</script>

{@render children()}

{#if !bare}
	<TopBar
		kind={hasLogo(path) ? 'home' : 'back'}
		{sources}
		source={going.startsWith('/source/') ? going : going === '/' ? '/' : undefined}
		menuOpen={menu}
		onmenu={() => (menu = true)}
	/>
	{#if place}<Dock places={DOCK} current={dockPlace(going) ?? place} open={tvDock.open} />{/if}
	{#if menu}
		<MoreMenu items={pageMenu.items} sources={sources.slice(1)} {session} onclose={() => (menu = false)} />
	{/if}
{/if}

<Notice text={notices.current?.text} />
