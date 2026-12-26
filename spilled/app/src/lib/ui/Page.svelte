<script lang="ts">
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';
	import type { Vault } from '../vault/vault.svelte.ts';
	import Backdrop from './Backdrop.svelte';
	import Logo from './Logo.svelte';
	import { dockPlace } from './navigation.ts';

	/** Every page: its picture, its name, its sections with the same space between them, and room for the dock. */
	interface Props {
		title: string;
		/** For the browser's tab, when it says more than the page's name. */
		tab?: string;
		note?: string | undefined;
		/** Without one it is the newest title in the vault. */
		art?: string | null | undefined;
		/**
		 * `home` and `title` start with a big picture and a `hero`. `narrow` is text or a list
		 * no wider than it reads well. `form` stands at the side, and `side` is one before signing
		 * in, with the logo. `pad` is the remote control.
		 */
		kind?: 'page' | 'narrow' | 'form' | 'side' | 'pad' | 'home' | 'title';
		/** Instead of the name in big letters, as in search, where the field is what matters. */
		quiet?: boolean;
		/** Instead of the picture. */
		behind?: Snippet;
		hero?: Snippet;
		subbar?: Snippet;
		children?: Snippet;
	}
	let { title, tab = title, note, art, kind = 'page', quiet = false, behind, hero, subbar, children }: Props = $props();
	const vault = $derived(page.data.vault as Vault | undefined);
	const picture = $derived(art ?? (hero ? undefined : vault?.playable.find((item) => item.backdrop)?.backdrop));
</script>

<svelte:head><title>{tab && `${tab} · `}Spilled Cinema</title></svelte:head>

{#if behind}
	{@render behind()}
{:else}
	<Backdrop url={picture} kind={kind === 'home' || kind === 'title' ? kind : 'page'} priority={Boolean(hero)} />
{/if}
<main class={[kind, { plain: !dockPlace(page.url.pathname) }]}>
	{#if subbar}<div class="subbar">{@render subbar()}</div>{/if}
	{#if kind === 'side'}<a class="logo" href="/" aria-label="Spilled Cinema"><Logo /></a>{/if}
	{#if hero}
		{@render hero()}
	{:else}
		<div class={['head', { unseen: quiet, noted: note }]}>
			<h1 class={kind === 'side' || kind === 'form' ? 'type-form-title' : 'type-title'}>{title}</h1>
			{#if note}<p class="type-meta text-muted">{note}</p>{/if}
		</div>
	{/if}
	{@render children?.()}
</main>

<style>
	.subbar { justify-self: center; }
	:global([data-size='tv']) main:not(.plain) {
		padding-left: calc(var(--dock-edge) + var(--dock-item) + 2 * var(--dock-pad) + var(--space-2xl));
		padding-bottom: var(--page-end-plain);
	}
	main {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-content: start;
		gap: var(--section-gap);
		min-height: 100dvh;
		padding: calc(var(--page-top) + env(safe-area-inset-top)) var(--page-margin)
			calc(var(--page-end) + env(safe-area-inset-bottom));
	}
	/* A page slides in from where it lies: one deeper from the right, back from the left. */
	:global([data-way='deeper']) main {
		--from: var(--page-from);
		animation: arrive var(--time-calm) var(--time-ease);
	}
	:global([data-way='back']) main {
		--from: calc(-1 * var(--page-from));
		animation: arrive var(--time-calm) var(--time-ease);
	}
	:global([data-way='beside']) main {
		animation: rise var(--time-calm) var(--time-ease);
	}
	/* Only moved: glass can't fade. */
	@keyframes arrive {
		from {
			transform: translateX(var(--from));
		}
	}
	@keyframes rise {
		from {
			transform: translateY(var(--rise));
		}
	}
	.plain {
		padding-bottom: calc(var(--page-end-plain) + env(safe-area-inset-bottom));
	}
	main > :global(.tabs) {
		margin-bottom: calc(var(--tabs-gap) - var(--section-gap));
	}
	.narrow {
		grid-template-columns: minmax(0, var(--text-width));
	}
	.home {
		padding-top: calc(var(--home-top) + env(safe-area-inset-top));
	}
	.title {
		padding-top: calc(var(--title-top) + env(safe-area-inset-top));
	}
	.side,
	.form {
		grid-template-columns: minmax(0, var(--form-width));
		justify-content: end;
		gap: var(--space-2xl);
		padding-top: calc(var(--side-top) + env(safe-area-inset-top));
		padding-inline: var(--side-margin);
	}
	.side {
		padding-top: calc(var(--wall-top) + env(safe-area-inset-top));
	}
	.pad {
		grid-template-columns: var(--pad-size);
		justify-content: center;
		justify-items: center;
		gap: var(--space-2xl);
	}
	/* The name stays at the side, where every page has it. */
	.pad .head {
		justify-self: start;
		width: max-content;
		max-width: calc(100vw - 2 * var(--page-margin));
		margin-left: calc((var(--pad-size) - 100vw) / 2 + var(--page-margin));
		margin-bottom: calc(var(--space-l) - var(--space-2xl));
	}
	.logo {
		position: absolute;
		top: calc(var(--bar-back-top) + env(safe-area-inset-top));
		left: var(--page-margin);
		display: grid;
		height: var(--round-size);
		align-items: center;
	}
	.head {
		display: grid;
		gap: var(--space-s);
	}
	.page .head,
	.narrow .head {
		margin-bottom: calc(var(--space-l) - var(--section-gap));
	}
	.noted {
		padding-bottom: var(--space-xl);
	}
	@media (max-width: 719px) {
		.side .noted {
			padding-bottom: 0;
		}
		.side,
		.form {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
