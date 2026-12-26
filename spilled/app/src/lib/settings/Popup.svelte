<script lang="ts">
	import { setContext, tick, untrack } from 'svelte';
	import type { Query, Session } from '#lib/api/index.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import { INLINE } from '#lib/ui/Choice.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Appearance from './Appearance.svelte';
	import Devices from './Devices.svelte';
	import Help from './Help.svelte';
	import People from './People.svelte';
	import Playback from './Playback.svelte';
	import Security from './Security.svelte';
	import Server from './Server.svelte';
	import { viewReads, VIEWS, viewsFor, type ViewReads } from './views.ts';

	/**
	 * The settings, over the page. On a computer their parts stand at the side. A phone shows
	 * the list of parts first, and one of them after it.
	 */
	interface Props {
		view: string | undefined;
		session: Query<Session>;
		onclose: () => void;
		/** What came with the page. Else the popup asks for it. */
		shown?: ViewReads | undefined;
		/** It is the page itself, so it is simply there. */
		still?: boolean;
	}
	let { view, session, onclose, shown, still = false }: Props = $props();
	setContext(INLINE, true);

	const open = $derived(view ?? VIEWS[0]!.id);
	const who = $derived(session.data);
	const reads = $derived(shown ?? viewReads(open, who));
	const places = $derived(viewsFor(who));
	const label = $derived(VIEWS.find(({ id }) => id === open)?.label ?? '');

	/** Which way what comes next slides in. Nothing does at first. */
	let way = $state<'deeper' | 'shallower'>();
	let part = $state<HTMLElement>();
	let list = $state<HTMLElement>();
	let last = untrack(() => view);
	$effect.pre(() => {
		if (view === last) return;
		way = view ? 'deeper' : 'shallower';
		const from = last;
		last = view;
		void tick().then(() => {
			part?.scrollTo({ top: 0 });
			// On a phone what had the focus is gone now.
			const focused = document.activeElement;
			if (focused && focused !== document.body && focused.getClientRects().length) return;
			const next = view ? part?.querySelector<HTMLElement>('[data-back]') : list?.querySelector<HTMLElement>(`[href$="/${from}"]`);
			next?.focus({ preventScroll: true });
		});
	});
</script>

<Sheet title="Settings" popup {still} {onclose}>
	<button type="button" class="close" aria-label="Close" onclick={onclose}><Icon name="x" /></button>
	<div class={['both', { inside: view }, way]}>
		<nav aria-label="Settings" bind:this={list}>
			<h2 class="type-head">Settings</h2>
			{#each places as { id, label, icon } (id)}
				<a
					class="type-label"
					href="/settings/{id}"
					aria-current={id === open ? 'page' : undefined}
					data-first={id === open || undefined}
					data-sveltekit-noscroll
				>
					<Icon name={icon} /><span>{label}</span><span class="more text-soft"><Icon name="chevron-right" small /></span>
				</a>
			{/each}
		</nav>
		<div class="part" bind:this={part}>
			<div class="head">
				<a class="back" href="/settings" aria-label="All settings" data-back data-sveltekit-noscroll><Icon name="arrow-left" /></a>
				<h2 class="type-head">{label}</h2>
			</div>
			{#key open}
				<div class="content">
					{#if !places.some(({ id }) => id === open)}
						<PageState
							title={who?.account ? 'Only for the owner' : 'You are not signed in'}
							text={who?.account ? 'Only the owner of this server can change this.' : 'Sign in to change this.'}
							action={who?.account ? undefined : { label: 'Sign in', icon: 'log-in', href: '/login' }}
						/>
					{:else if open === 'playback'}<Playback />
					{:else if open === 'appearance'}<Appearance />
					{:else if open === 'devices'}<Devices session={who} {reads} />
					{:else if open === 'security'}<Security session={who} {reads} />
					{:else if open === 'accounts'}<People session={who} {reads} />
					{:else if open === 'server'}<Server {session} {reads} />
					{:else}<Help status={reads.status?.data} />{/if}
				</div>
			{/key}
		</div>
	</div>
</Sheet>

<style>
	.close {
		position: absolute;
		z-index: 1;
		top: var(--popup-pad);
		right: var(--popup-pad);
		display: grid;
		width: var(--small-round-size);
		height: var(--small-round-size);
		place-items: center;
		border-radius: var(--pill);
	}
	.both {
		display: grid;
		flex: 1;
		grid-template-columns: var(--popup-places) minmax(0, 1fr);
		min-height: 0;
	}
	nav,
	.part {
		overflow-x: hidden;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: var(--popup-pad);
		scrollbar-width: thin;
	}
	nav {
		display: flex;
		flex-direction: column;
		gap: var(--space-2xs);
		border-right: 1px solid var(--divider);
	}
	h2 {
		display: flex;
		min-height: var(--small-round-size);
		align-items: center;
	}
	nav h2 {
		margin-bottom: var(--space-m);
		padding-left: var(--space-m);
	}
	nav a {
		display: flex;
		flex: none;
		min-height: var(--menu-row);
		align-items: center;
		gap: var(--space-m);
		padding-inline: var(--space-m);
		border-radius: var(--option-radius);
		transition: background-color var(--time-quick);
	}
	nav a > span:first-of-type {
		flex: 1;
	}
	nav a:focus-visible {
		outline-offset: calc(-1 * var(--focus-width));
	}
	.more,
	.back {
		display: none;
	}
	[aria-current] {
		background: var(--selected);
	}
	@media (hover: hover) {
		nav a:not([aria-current]):hover,
		.close:hover,
		.back:hover {
			background: var(--hover);
		}
	}
	.head {
		display: flex;
		align-items: center;
		gap: var(--space-s);
		margin-bottom: var(--space-l);
		padding-right: calc(var(--small-round-size) + var(--space-s));
	}
	.content {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2xl);
	}
	.deeper .content,
	.shallower .content {
		animation: rise var(--time-calm) var(--time-ease);
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(var(--rise));
		}
	}
	@keyframes slide {
		from {
			opacity: 0;
			transform: translateX(var(--from));
		}
	}
	@media (max-width: 719px) {
		.both {
			grid-template-columns: minmax(0, 1fr);
		}
		nav {
			border: 0;
		}
		nav a {
			min-height: var(--list-row);
		}
		nav a + a {
			border-top: 1px solid var(--divider);
			border-radius: 0;
		}
		nav [aria-current] {
			background: none;
		}
		.more {
			display: block;
		}
		.back {
			display: grid;
			width: var(--small-round-size);
			height: var(--small-round-size);
			flex: none;
			place-items: center;
			margin-left: calc(-1 * var(--space-s));
			border-radius: var(--pill);
		}
		.both:not(.inside) .part,
		.inside nav {
			display: none;
		}
		.deeper .part {
			--from: var(--page-from);
			animation: slide var(--time-calm) var(--time-ease);
		}
		.shallower nav {
			--from: calc(-1 * var(--page-from));
			animation: slide var(--time-calm) var(--time-ease);
		}
		.deeper .content {
			animation: none;
		}
	}
</style>
