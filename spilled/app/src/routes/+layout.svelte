<script lang="ts">
	import '#lib/design/theme.css';
	import { afterNavigate, beforeNavigate, goto, onNavigate, refreshAll } from '$app/navigation';
	import { navigating, page, updated } from '$app/state';
	import { browser } from '$app/env';
	import { onMount } from 'svelte';
	import { markHydrated } from '#lib/api/load.ts';
	import { reads, tabCache } from '#lib/api/index.ts';
	import { notices, openVault } from '#lib/app.svelte.ts';
	import { gate } from '#lib/auth/gate.ts';
	import { isTv } from '#lib/design/size.ts';
	import { DESKTOP_FROM } from '#lib/design/theme.ts';
	import { quality } from '#lib/glass/quality.svelte.ts';
	import { animate } from '#lib/glass/spring.ts';
	import { Here } from '#lib/here.svelte.ts';
	import { prefetchOnIntent } from '#lib/prefetch.ts';
	import { getPref } from '#lib/prefs.ts';
	import { listenToKeys } from '#lib/remote/keys.ts';
	import { remoteSetup } from '#lib/remote/open.svelte.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import Dock from '#lib/ui/Dock.svelte';
	import type { IconName } from '#lib/ui/icons.ts';
	import { pageMenu } from '#lib/ui/menu.svelte.ts';
	import { DOCK, dockPlace, hasLogo, sourceTabs } from '#lib/ui/navigation.ts';
	import Notice from '#lib/ui/Notice.svelte';
	import TopBar from '#lib/ui/TopBar.svelte';
	import { finder } from '#lib/watchable.ts';

	let { data, children } = $props();
	// Before a page or the player listens.
	if (browser) listenToKeys();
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
	let searchOpen = $state(false);
	let SearchPalette = $state.raw<(typeof import('#lib/ui/SearchPalette.svelte'))['default']>();
	$effect(() => {
		if (searchOpen && !SearchPalette) {
			void import('#lib/ui/SearchPalette.svelte').then(
				(module) => (SearchPalette = module.default),
				() => {
					searchOpen = false;
					void goto('/search');
				}
			);
		}
	});
	let MoreMenu = $state.raw<(typeof import('#lib/ui/MoreMenu.svelte'))['default']>();
	const readyMenu = () => void import('#lib/ui/MoreMenu.svelte').then((m) => (MoreMenu = m.default), () => (menu = false));

	/** What a remote does. Only a TV loads it. */
	let tv = $state.raw<typeof import('#lib/remote/tv.svelte.ts')>();
	async function toMain() {
		if (!isTv()) return;
		// Also for the player, where Home has to work.
		tv ??= await import('#lib/remote/tv.svelte.ts');
		if (watching) return;
		tv.focusPage();
	}

	// Everywhere only what can be played shows, so the vault has to know what that is.
	const here = new Here();
	const allowed = $derived(Boolean(session?.account || session?.guest));
	const find = $derived(allowed ? finder(data.providers?.data, here.list) : undefined);
	$effect(() => {
		if (find) data.vault.watchable(find);
	});

	let RemoteSetup = $state.raw<(typeof import('#lib/remote/RemoteSetup.svelte'))['default']>();
	$effect(() => {
		if (!remoteSetup.open || RemoteSetup) return;
		void import('#lib/remote/RemoteSetup.svelte').then((m) => (RemoteSetup = m.default), () => (remoteSetup.open = false));
	});

	// ------------------------------------------------------------------- settings

	/** Over the page someone is on, with an address of its own. */
	const SETTINGS = '/settings/[[view]]';
	const over = $derived(page.shallow?.route?.id === SETTINGS ? page.shallow : undefined);
	/** How many steps back lead out of them. */
	const depth = () => (page.state as { depth?: number }).depth ?? 1;
	let Popup = $state.raw<(typeof import('#lib/settings/Popup.svelte'))['default']>();
	$effect(() => {
		// When it can't be loaded, their own page may work.
		if (over && !Popup) import('#lib/settings/Popup.svelte').then((m) => (Popup = m.default), () => location.reload());
	});
	function openSettings(url: URL) {
		const wide = innerWidth >= DESKTOP_FROM;
		// On a computer the parts are beside each other. On a phone one leads to the other.
		if (over && !wide && url.pathname === '/settings' && depth() > 1) return history.back();
		const replace = Boolean(over) && (wide || url.pathname === '/settings');
		void goto(url, { shallow: true, replace, state: { depth: over ? depth() + (replace ? 0 : 1) : 1 } });
	}

	onMount(() => {
		settings.open();
		quality.forced = settings.level;
		const stopGlass = quality.start();
		markHydrated();
		// The tests and the speed check wait for this.
		void toMain().finally(() => performance.mark('spilled:ready'));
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
		void data.session.ready.then(async () => {
			if (data.session.data) void openVault(data.session.data);
			// Without a connection the page came without a session, and so without the sources.
			if (allowed && !data.providers) await refreshAll();
		});

		// A page restored or left in the background may never get another chance to save.
		const leave = () => void data.vault.flush({ leaving: true });
		const visibility = () => {
			if (document.visibilityState === 'hidden') leave();
			else {
				void data.vault.refresh();
				if (allowed) reads().watchable();
			}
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
		const keys = (event: KeyboardEvent) => {
			if (
				(event.metaKey || event.ctrlKey) &&
				event.key.toLowerCase() === 'k' &&
				allowed &&
				!watching
			) {
				event.preventDefault();
				searchOpen = !searchOpen;
				return;
			}
			if (!isTv()) return;
			tv?.remoteKey(event, {
				watching,
				menu: () => {
					readyMenu();
					menu = true;
				}
			});
		};
		addEventListener('keydown', keys);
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

	afterNavigate(({ shallow }) => {
		menu = false;
		searchOpen = false;
		if (shallow) return;
		void toMain();
	});

	// A new version is out. Switching screens is when a full load goes unnoticed, except
	// on the way to the player, which would lose its sound and fullscreen.
	beforeNavigate(({ from, to, type, shallow, willUnload, cancel }) => {
		if (shallow) return;
		if (to?.url && !willUnload && type !== 'popstate' && to.route.id === SETTINGS && from?.route.id !== SETTINGS) {
			cancel();
			openSettings(to.url);
			return;
		}
		if (!updated.current || willUnload || type === 'popstate' || !to?.url || watching) return;
		cancel();
		location.href = to.url.href;
	});

	// ------------------------------------------------------- from one page to the next

	const step = (path: string | undefined) => DOCK.findIndex(({ href }) => href === path);
	// Only a slide, in `Page`. A cross-fade by the browser holds the page back while it takes
	// its pictures, on Safari for a second or more.
	onNavigate((navigation) => {
		const { from, to, type, shallow } = navigation;
		if (shallow) return;
		// Swiping back on an iPhone already shows the page coming.
		const shown = type === 'popstate' && navigation.event.hasUAVisualTransition;
		const beside = step(from?.url.pathname) >= 0 && step(to?.url.pathname) >= 0;
		const back = type === 'popstate' && navigation.delta < 0;
		document.documentElement.dataset.way = shown ? 'none' : beside ? 'beside' : back ? 'back' : 'deeper';
	});
</script>

{@render children()}

{#if !bare}
	<TopBar
		kind={hasLogo(path) ? 'home' : 'back'}
		{sources}
		source={going.startsWith('/source/') ? going : going === '/' ? '/' : undefined}
		menuOpen={menu}
		onsearch={() => (searchOpen = true)}
		onmenu={() => {
			readyMenu();
			menu = true;
		}}
	/>
	{#if place}
		<Dock
			places={DOCK}
			sources={sources.slice(1, 6).map(({ id, label, icon }) => ({ href: id, label, icon: icon as IconName }))}
			current={settings.tv && going.startsWith('/source/') ? going : (dockPlace(going) ?? place)}
			open={tv?.tvDock.open ?? false}
		/>
	{/if}
	{#if menu && MoreMenu}
		<MoreMenu items={pageMenu.items} sources={sources.slice(1)} {session} onclose={() => (menu = false)} />
	{/if}
{/if}

{#if over && Popup}
	<Popup
		view={(over.params as { view?: string } | null)?.view}
		session={data.session}
		onclose={() => history.go(-depth())}
	/>
{/if}

{#if remoteSetup.open && RemoteSetup}
	<RemoteSetup onclose={() => (remoteSetup.open = false)} />
{/if}

<Notice notice={notices.current} onclose={() => notices.hide()} />

{#if searchOpen && allowed && SearchPalette}
	<SearchPalette providers={data.providers?.data} vault={data.vault} onclose={() => (searchOpen = false)} />
{/if}
