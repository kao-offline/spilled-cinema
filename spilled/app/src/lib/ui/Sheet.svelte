<script lang="ts">
	import { page } from '$app/state';
	import { onMount, tick, type Snippet } from 'svelte';
	import { LOOK, SPRINGS } from '../design/theme.ts';
	import Glass from '../glass/Glass.svelte';
	import { Spring, animate, reducedMotion } from '../glass/spring.ts';
	import { remoteTarget } from '../remote/receiver.ts';
	import Icon from './Icon.svelte';
	import { fade, leave } from './motion.ts';

	/** A panel over the page: from below on a phone, at the side elsewhere. */
	interface Props {
		title: string;
		onclose: () => void;
		/** Shows a part of what was there before, and this leads back. */
		onback?: (() => void) | undefined;
		class?: string;
		/** Inside the player, which may be turned sideways. */
		inside?: boolean;
		/** Large and in the middle, with a head of its own. */
		popup?: boolean;
		/** It came with the page, so it is simply there. */
		still?: boolean;
		children: Snippet;
	}
	let { title, onclose, onback, class: className = '', inside = false, popup = false, still = false, children }: Props = $props();
	const id = $props.id();
	let sheet = $state<HTMLElement>();
	let place = $state<HTMLElement>();
	const from = page.url.pathname;
	const phone = () => matchMedia('(max-width: 719px)').matches && document.documentElement.dataset.size !== 'tv';
	const way = () => (popup || (phone() && !inside) ? 'Y' : 'X');
	const goes = leave(way, () => page.url.pathname === from);

	const FOCUSABLE = 'a[href], button:not(:disabled), input, select, textarea';
	const stops = () =>
		[...(sheet?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((stop) => stop.getClientRects().length);

	onMount(() => {
		const before = document.activeElement as HTMLElement | null;
		// What is chosen now, or the first thing that can be. Not the button that closes it.
		const [close, first] = stops();
		(sheet?.querySelector<HTMLElement>('[aria-checked="true"], [data-first]') ?? first ?? close)?.focus({
			preventScroll: true
		});
		const away = new Spring(reducedMotion() || still ? 0 : 1, SPRINGS.open);
		away.target = 0;
		const axis = way();
		const step = (seconds: number) => {
			const moving = away.step(seconds, 0.0005);
			const part = `calc(${away.value.toFixed(4)} * (100% + var(--page-margin)))`;
			if (place) place.style.transform = moving ? `translate${axis}(${part})` : 'none';
			return moving;
		};
		step(0);
		animate(step);
		const stopRemote = remoteTarget((action) => {
			if (action !== 'back') return false;
			(onback ?? onclose)();
			return true;
		});
		return () => {
			stopRemote();
			before?.focus({ preventScroll: true });
		};
	});

	// Another part of it: what had the focus is gone.
	$effect(() => {
		void title;
		void tick().then(() => {
			if (!sheet || sheet.contains(document.activeElement)) return;
			const [first, second] = stops();
			(sheet.querySelector<HTMLElement>('.rows [aria-checked="true"], .rows button, .rows a') ?? second ?? first)?.focus({ preventScroll: true });
		});
	});

	function key(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			(onback ?? onclose)();
		} else if (event.key === 'Tab') {
			const all = stops();
			const [first, last] = [all[0], all.at(-1)];
			const edge = event.shiftKey ? first : last;
			if (document.activeElement !== edge) return;
			event.preventDefault();
			(event.shiftKey ? last : first)?.focus();
		}
		// The player has its own keys. While a sheet is open they are for the sheet.
		if (inside) event.stopPropagation();
	}
</script>

<div class={['over', { inside, popup, still }, className]}>
	<button type="button" class="veil" out:fade|global tabindex="-1" aria-hidden="true" onclick={onclose}></button>
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div
		class="place"
		bind:this={place}
		role="dialog"
		aria-modal="true"
		aria-labelledby={popup ? undefined : id}
		aria-label={popup ? title : undefined}
		tabindex="-1"
		onkeydown={key}
		out:goes|global
	>
		<Glass frost={LOOK.sheetBlur} radius="var(--sheet-radius)" highlight={0.1} floats wide>
			<div class="sheet" bind:this={sheet}>
				{#if popup}
					{@render children()}
				{:else}
					<div class="top">
						{#if onback}
							<button type="button" class="close" aria-label="Back" onclick={onback}><Icon name="arrow-left" /></button>
						{/if}
						<h2 class="type-head" {id}>{title}</h2>
						<button type="button" class="close" aria-label="Close" onclick={onclose}><Icon name="x" /></button>
					</div>
					<div class="rows">{@render children()}</div>
				{/if}
			</div>
		</Glass>
	</div>
</div>

<style>
	.over {
		position: fixed;
		z-index: 40;
		inset: 0;
		overflow: hidden;
	}
	.over.inside {
		position: absolute;
	}
	.veil {
		position: absolute;
		inset: 0;
		background: var(--veil);
		cursor: default;
		animation: show var(--time-calm);
	}
	.inside .veil {
		background: none;
	}
	@keyframes show {
		from {
			opacity: 0;
		}
	}
	.place {
		position: absolute;
		right: max(var(--page-margin), env(safe-area-inset-right));
		bottom: max(var(--page-margin), env(safe-area-inset-bottom));
		width: min(var(--sheet-width), 100% - 2 * var(--page-margin));
		outline: none;
		will-change: transform;
	}
	.popup .place {
		right: max(var(--page-margin), (100% - var(--popup-width)) / 2);
		width: min(var(--popup-width), 100% - 2 * var(--page-margin));
	}
	.still .veil {
		animation: none;
	}
	.popup .sheet {
		height: min(var(--popup-height), 86dvh);
		max-height: none;
	}
	.sheet {
		position: relative;
		display: flex;
		flex-direction: column;
		max-height: min(var(--sheet-height), var(--sheet-room, 80dvh));
	}
	.inside .sheet {
		--sheet-room: calc(100cqh - 2 * var(--page-margin));
	}
	.top {
		display: flex;
		flex: none;
		align-items: center;
		justify-content: space-between;
		padding: var(--sheet-pad) var(--sheet-pad) var(--space-s);
	}
	h2 {
		flex: 1;
		padding-left: var(--space-s);
	}
	.close {
		display: grid;
		width: var(--small-round-size);
		height: var(--small-round-size);
		place-items: center;
		border-radius: var(--pill);
	}
	@media (hover: hover) {
		.close:hover {
			background: var(--hover);
		}
	}
	.rows {
		--list-pad: var(--space-m);
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: var(--space-xs) var(--sheet-pad) var(--sheet-pad);
		scrollbar-width: thin;
	}
	@media (min-width: 720px) {
		.over:not(.inside) .place {
			top: calc(var(--bar-back-top) + var(--round-size) + var(--space-xl));
			bottom: auto;
		}
		.over.popup .place {
			top: calc((100dvh - min(var(--popup-height), 86dvh)) / 2);
		}
	}
	.command .place {
		top: calc((100dvh - min(var(--command-height), 78dvh)) / 2);
		right: max(var(--page-margin), calc((100% - var(--command-width)) / 2));
		bottom: auto;
		width: min(var(--command-width), calc(100% - 2 * var(--page-margin)));
	}
	.command .sheet {
		height: min(var(--command-height), 78dvh);
		max-height: none;
	}
</style>
