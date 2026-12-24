<script lang="ts">
	import { goto } from '$app/navigation';
	import { isHydrated } from '#lib/api/load.ts';
	import IconButton from './IconButton.svelte';
	import Actions from './Actions.svelte';
	import Logo from './Logo.svelte';
	import Tabs, { type Tab } from './Tabs.svelte';

	interface Props {
		/** The logo with the sources, or the way back. */
		kind: 'home' | 'back';
		sources?: Tab[];
		source?: string;
		menuOpen?: boolean;
		onsearch?: () => void;
		onmenu: () => void;
	}
	let { kind, sources = [], source, menuOpen = false, onsearch, onmenu }: Props = $props();

	/** It loads while the finger is still down. */
	const soon = () => void import('./MoreMenu.svelte').catch(() => {});
	function search(event: MouseEvent) {
		if (!onsearch || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		onsearch();
	}

	/** One step back when there is one inside the app, else Home. */
	function back(event: MouseEvent) {
		if (event.metaKey || event.ctrlKey || event.shiftKey) return;
		event.preventDefault();
		if (isHydrated() && history.length > 1 && (history.state || document.referrer.startsWith(location.origin))) history.back();
		else void goto('/', { replace: true });
	}
</script>

<header class={kind}>
	{#if kind === 'home'}
		<a class="logo" href="/" aria-label="Spilled Cinema, Home"><Logo /></a>
		{#if sources.length > 1}
			<div class="sources"><Tabs kind="sources" label="Sources" tabs={sources} selected={source} /></div>
		{/if}
		<div class="tools">
			<IconButton icon="search" label="Search" href="/search" size="bar" onclick={search as never} aria-keyshortcuts="Control+K Meta+K" />
			<span class="wide">
				<Actions
					size="bar"
					actions={[
						{ icon: 'settings', label: 'Settings', href: '/settings' },
						{ icon: 'user', label: 'Account', href: '/account' }
					]}
				/>
			</span>
			<span class="tv"><IconButton icon="ellipsis" label="More" size="bar" aria-expanded={menuOpen} onclick={onmenu} onpointerdown={soon} /></span>
		</div>
	{:else}
		<IconButton icon="arrow-left" label="Back" href="/" onclick={back as never} />
		<IconButton icon="ellipsis" label="More" aria-expanded={menuOpen} onclick={onmenu} onpointerdown={soon} />
	{/if}
</header>

<style>
	header {
		position: absolute;
		z-index: 10;
		top: calc(var(--bar-top) + env(safe-area-inset-top));
		left: 0;
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		width: 100%;
		padding-inline: max(var(--page-margin), env(safe-area-inset-left));
	}
	.back {
		display: flex;
		justify-content: space-between;
		top: calc(var(--bar-back-top) + env(safe-area-inset-top));
	}
	.logo {
		justify-self: start;
		border-radius: var(--option-radius);
	}
	.sources {
		grid-column: 2;
		min-width: 0;
		max-width: 100%;
	}
	.tools {
		display: flex;
		grid-column: 3;
		gap: var(--space-l);
		justify-self: end;
	}
	.tv {
		display: none;
	}
	@media (max-width: 719px) {
		.home {
			grid-template-columns: auto 1fr auto;
			gap: var(--space-m);
		}
		.sources {
			justify-self: start;
		}
		.wide {
			display: none;
		}
	}
	:global([data-size='tv']) .wide {
		display: none;
	}
	:global([data-size='tv']) .tv {
		display: block;
	}
	:global([data-size='tv']) .sources {
		display: none;
	}
</style>
