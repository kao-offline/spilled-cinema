<script lang="ts" module>
	import type { IconName } from './icons.ts';

	export type Tab = { id: string; label: string; href?: string; icon?: IconName | 'sign' };
</script>

<script lang="ts">
	import { LOOK } from '../design/theme.ts';
	import Droplet from '../glass/Droplet.svelte';
	import Glass from '../glass/Glass.svelte';
	import Icon from './Icon.svelte';
	import Logo from './Logo.svelte';
	import { Slide } from './slide.svelte.ts';

	/** A few choices in one pill. With `href` they are links, else buttons. */
	interface Props {
		tabs: Tab[];
		selected: string | undefined;
		onselect?: (id: string) => void;
		label: string;
		/** `sources` is the pill in the bar at the top. */
		kind?: 'tabs' | 'sources';
		compact?: boolean;
	}
	let { tabs, selected, onselect, label, kind = 'tabs', compact = false }: Props = $props();

	const slide = new Slide();
	let box = $state<HTMLElement>();
	const items: Record<string, HTMLElement | undefined> = $state({});
	$effect(() => slide.to(box, selected === undefined ? undefined : items[selected]));

	/** More seasons than fit scroll sideways, and the chosen one is in sight. */
	$effect(() => {
		const item = selected === undefined ? undefined : items[selected];
		const scroller = box?.parentElement;
		if (!item || !scroller) return;
		// Once the page is laid out for drawing, not in the middle of building it.
		const frame = requestAnimationFrame(() => {
			if (scroller.scrollWidth <= scroller.clientWidth) return;
			scroller.scrollTo({ left: item.offsetLeft - (scroller.clientWidth - item.offsetWidth) / 2 });
		});
		return () => cancelAnimationFrame(frame);
	});
</script>

<div class={['fit', kind, { compact }]}>
	<Glass as={kind === 'sources' ? 'nav' : 'div'} role={kind === 'tabs' ? 'group' : undefined} aria-label={label} highlight={LOOK.highlight} wide={kind === 'tabs'}>
		<div class="scroller">
			<div class={['line', { moving: slide.moving }]} bind:this={box}>
				{#if slide.moving}<Droplet highlight={LOOK.highlight} bind:this={slide.view} />{/if}
				{#each tabs as tab (tab.id)}
					{const chosen = $derived(tab.id === selected)}
					<svelte:element
						this={tab.href ? 'a' : 'button'}
						bind:this={items[tab.id]}
						href={tab.href}
						type={tab.href ? undefined : 'button'}
						data-sveltekit-replacestate={tab.href && kind === 'tabs' ? true : undefined}
						data-sveltekit-noscroll={tab.href && kind === 'tabs' ? true : undefined}
						aria-current={tab.href && chosen ? 'page' : undefined}
						aria-pressed={tab.href ? undefined : chosen}
						aria-label={kind === 'sources' ? tab.label : undefined}
						class={['item', { chosen }]}
						onclick={onselect && (() => onselect(tab.id))}
						role={tab.href ? undefined : 'button'}
					>
						{#if tab.icon === 'sign'}<Logo kind="sign" />{:else if tab.icon}<Icon name={tab.icon} />{/if}
						<span class={compact ? 'type-small' : 'type-tab'}>{tab.label}</span>
					</svelte:element>
				{/each}
			</div>
		</div>
	</Glass>
</div>

<style>
	.compact .line { width: 100%; }
	.compact .item {
		flex: 1 1 0;
		min-width: var(--tab-width);
		padding-inline: var(--space-s);
		white-space: normal;
		text-align: center;
	}
	.fit.tabs {
		max-width: 100%;
		width: fit-content;
	}
	.scroller {
		height: 100%;
		overflow-x: auto;
		border-radius: var(--pill);
		scrollbar-width: none;
	}
	.scroller::-webkit-scrollbar {
		display: none;
	}
	.line {
		position: relative;
		display: flex;
		width: max-content;
		min-width: 100%;
		height: var(--tabs-height);
		padding: var(--tabs-pad);
	}
	.sources .line {
		height: var(--bar-height);
	}
	.item {
		position: relative;
		display: flex;
		flex: 1 0 auto;
		align-items: center;
		justify-content: center;
		gap: var(--space-s);
		min-width: var(--tab-width);
		padding-inline: var(--space-l);
		border-radius: var(--pill);
		white-space: nowrap;
	}
	.sources .item {
		min-width: var(--source-item);
		padding-inline: var(--source-pad);
	}
	.sources span {
		display: var(--source-name);
	}
	.item:focus-visible {
		outline-offset: calc(-1 * var(--focus-width));
	}
	@media (hover: hover) {
		.item:not(.chosen):hover {
			background: var(--hover);
		}
	}
	.chosen {
		background: var(--glass-highlight);
	}
	.moving .chosen {
		background: none;
	}
	@media (max-width: 719px) {
		.compact .item { min-width: 0; }
		.fit.tabs {
			width: 100%;
		}
	}
</style>
