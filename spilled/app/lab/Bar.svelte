<script lang="ts" module>
	import type { IconName } from './Icon.svelte';

	export interface Tab {
		id: IconName;
		label: string;
	}
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import Droplet from '#lib/glass/Droplet.svelte';
	import Glass from '#lib/glass/Glass.svelte';
	import { LOOK } from '#lib/design/theme.ts';
	import { SPRINGS } from '#lib/design/theme.ts';
	import { Spring, animate, reducedMotion } from '#lib/glass/spring.ts';
	import Icon from './Icon.svelte';
	import { titles, type Title } from './media.ts';

	/** Navigation and search, in one place because they share the space. */
	interface Props {
		tabs: Tab[];
		/** The edge of the screen it keeps to, for each size. */
		at: { phone: 'top' | 'bottom'; desktop: 'top' | 'bottom' };
		onopen: (title: Title, from: HTMLElement) => void;
	}
	let { tabs, at: places, onopen }: Props = $props();

	const GAP = 10;
	const PAD = 5;
	const mix = (from: number, to: number, part: number) => from + (to - from) * part;
	const within = (value: number) => Math.min(1, Math.max(0, value));

	let selected = $state(0);
	let searching = $state(false);
	let words = $state('');
	const found = $derived(titles.filter(({ name }) => name.toLowerCase().includes(words.trim().toLowerCase())));

	let dock = $state<HTMLElement>();
	let search = $state<HTMLElement>();
	let dockGlass = $state<Glass>();
	let searchGlass = $state<Glass>();
	let droplet = $state<Droplet>();
	let field = $state<HTMLInputElement>();
	let panel = $state<HTMLElement>();
	let rows = $state<HTMLElement>()!;
	let opener = $state<HTMLButtonElement>();
	const buttons = $state<HTMLButtonElement[]>([]);

	/** Where the droplet is, counted in tabs, so that condensing doesn't disturb it. */
	const at = new Spring(0, [300, 23]);
	const condensed = new Spring(0, SPRINGS.calm);
	/** Sideways leads and height follows, which makes the growth look poured. */
	const openAcross = new Spring(0, SPRINGS.open);
	const openDown = new Spring(0, SPRINGS.open);
	/** While a finger drags the droplet it tells where to. */
	let dragged: number | undefined;
	let widths: number[] = [];
	let phone = true;
	let bottom = true;

	$effect(() => {
		const measure = () => {
			phone = innerWidth < 720;
			bottom = places[phone ? 'phone' : 'desktop'] === 'bottom';
			widths = buttons.map((tab) => {
				if (phone) return Math.min(76, (innerWidth - 24 - 62 - GAP - 2 * PAD) / tabs.length);
				const label = tab.querySelector<HTMLElement>('.label')!;
				label.style.setProperty('--wide', `${label.scrollWidth}px`);
				return label.scrollWidth + 24 + 8 + 34;
			});
			animate(step);
		};
		measure();
		addEventListener('resize', measure);
		addEventListener('scroll', scrolled, { passive: true });
		return () => {
			removeEventListener('resize', measure);
			removeEventListener('scroll', scrolled);
		};
	});

	let turn = 0;
	let lastTop = 0;
	/** Condenses after some way down, and expands as soon as it goes up again. */
	function scrolled() {
		const top = Math.max(0, Math.min(scrollY, document.documentElement.scrollHeight - innerHeight));
		const down = top > lastTop;
		if (down !== condensed.target > 0) {
			if (Math.abs(top - turn) > (down ? 40 : 12) || top < 10) go(condensed, down && top > 40 ? 1 : 0);
		} else turn = top;
		lastTop = top;
	}

	function go(spring: Spring, target: number) {
		if (spring.target === target) return;
		spring.target = target;
		if (reducedMotion()) spring.jump(target);
		animate(step);
	}

	function step(seconds: number): boolean {
		if (!dock || !search || !widths.length) return false;
		let moving = condensed.step(seconds);
		moving = openAcross.step(seconds) || moving;
		moving = openDown.step(seconds) || moving;
		if (dragged !== undefined) at.target = dragged;
		moving = at.step(seconds) || moving;

		const small = condensed.value;
		const across = openAcross.value;
		const down = openDown.value;
		const height = mix(phone ? 62 : 54, 46, small);
		const wide = widths.map((width) => mix(width, 50, small));
		const dockWidth = wide.reduce((sum, width) => sum + width, 2 * PAD);
		const left = (innerWidth - dockWidth - GAP - height) / 2;
		const edge = bottom ? innerHeight - (phone ? 14 : 20) - height : 16;

		// The dock leaves while search is open: glass never lies on glass.
		const away = (bottom ? 1 : -1) * 110 * Math.max(0, across * 1.5);
		dock.style.transform = `translate(${left}px, ${edge + away}px)`;
		dock.style.setProperty('--small', within(small).toFixed(3));
		dock.inert = searching;
		dockGlass?.shape(dockWidth, height);
		buttons.forEach((tab, n) => (tab.style.width = `${wide[n]}px`));

		// Between two tabs it is that far between their middles and sizes.
		const middles = wide.map((width, n) => wide.slice(0, n).reduce((sum, w) => sum + w, PAD) + width / 2);
		const last = tabs.length - 1;
		const from = Math.min(last - 1, Math.max(0, Math.floor(at.value)));
		const part = at.value - from;
		const middle = mix(middles[from]!, middles[from + 1]!, part);
		const width = mix(wide[from]!, wide[from + 1]!, within(part));
		const pitch = middles[from + 1]! - middles[from]!;
		const dropping = droplet?.draw(seconds, middle, height / 2, at.velocity * pitch, width, height - 2 * PAD, [PAD, dockWidth - PAD]);

		const openWidth = phone ? innerWidth - 24 : Math.min(560, innerWidth - 24);
		const openHeight = phone ? Math.min(520, visibleHeight() - 40) : 468;
		const openLeft = (innerWidth - openWidth) / 2;
		const openTop = bottom ? visibleHeight() - (phone ? 14 : 20) - openHeight : 16;
		const now = {
			x: mix(left + dockWidth + GAP, openLeft, across),
			y: mix(edge, openTop, down),
			w: Math.max(height, mix(height, openWidth, across)),
			h: Math.max(height, mix(height, openHeight, down))
		};
		search.style.transform = `translate(${now.x}px, ${now.y}px)`;
		// The panel has its final size all along and is uncovered, so its rows never move about.
		const shown = within((down - 0.35) / 0.65);
		if (panel) {
			panel.style.width = `${openWidth}px`;
			panel.style.height = `${openHeight}px`;
			panel.style.opacity = shown.toFixed(3);
			// Each row arrives a little after the one before, from the same spring.
			[...rows.children].forEach((row, n) => {
				(row as HTMLElement).style.transform = shown < 1 ? `translateY(${(1 - shown) * (14 + n * 12)}px)` : '';
			});
		}
		if (opener) opener.style.width = opener.style.height = `${mix(height, 58, within(across))}px`;
		searchGlass?.shape(now.w, now.h, mix(height / 2, 30, within(down)), Math.round(within(down) * 14));
		return moving || Boolean(dropping);
	}

	/** Without the part a keyboard covers. */
	const visibleHeight = () => visualViewport?.height ?? innerHeight;

	async function openSearch() {
		searching = true;
		go(openAcross, 1);
		go(openDown, 1);
		await tick();
		field?.focus({ preventScroll: true });
	}
	function closeSearch() {
		searching = false;
		go(openAcross, 0);
		go(openDown, 0);
		opener?.focus({ preventScroll: true });
	}
	function pick(title: Title, event: MouseEvent) {
		const from = (event.currentTarget as HTMLElement).querySelector('img');
		closeSearch();
		if (from) onopen(title, from);
	}

	function choose(tab: number) {
		selected = tab;
		go(at, tab);
		if (tab === 0) scrollTo({ top: 0, behavior: reducedMotion() ? 'instant' : 'smooth' });
	}

	/** A finger can pull the droplet along the dock. */
	function drag(event: PointerEvent) {
		if (event.button || !dock) return;
		const start = event.clientX;
		const track = (move: PointerEvent) => {
			if (dragged === undefined && Math.abs(move.clientX - start) < 8) return;
			const box = dock!.getBoundingClientRect();
			const part = (move.clientX - box.x - PAD) / (box.width - 2 * PAD);
			dragged = Math.min(tabs.length - 1, Math.max(0, part * tabs.length - 0.5));
			animate(step);
		};
		const drop = () => {
			removeEventListener('pointermove', track);
			removeEventListener('pointerup', drop);
			removeEventListener('pointercancel', drop);
			if (dragged === undefined) return;
			const tab = Math.round(dragged);
			dragged = undefined;
			selected = tab;
			go(at, tab);
		};
		addEventListener('pointermove', track);
		addEventListener('pointerup', drop);
		addEventListener('pointercancel', drop);
	}
</script>

<svelte:window onkeydown={(event) => event.key === 'Escape' && searching && closeSearch()} />

<div class="place" bind:this={dock} onpointerdown={drag} role="presentation">
	<Glass as="nav" aria-label="Lab" bind:this={dockGlass} highlight={LOOK.highlight} pressable>
		<Droplet highlight={LOOK.highlight} bind:this={droplet} />
		<div class="tabs">
			{#each tabs as { id, label }, n (id)}
				<button
					type="button"
					bind:this={buttons[n]}
					aria-current={selected === n ? 'page' : undefined}
					aria-label={label}
					onclick={() => choose(n)}
				>
					<Icon name={id} /><span class="label">{label}</span>
				</button>
			{/each}
		</div>
	</Glass>
</div>

<div class="place" bind:this={search}>
	<Glass as="search" bind:this={searchGlass} pressable={!searching} radius={30}>
		<div class="search">
			<button
				type="button"
				class="opener"
				bind:this={opener}
				aria-label={searching ? 'Close search' : 'Search'}
				aria-expanded={searching}
				onclick={() => (searching ? closeSearch() : openSearch())}
			>
				<Icon name="search" />
			</button>
			<div class="panel" bind:this={panel} inert={!searching}>
				<input bind:this={field} bind:value={words} type="search" placeholder="Search" aria-label="Search titles" />
				<ul bind:this={rows}>
					{#each found.slice(0, 5) as title (title.id)}
						<li>
							<button type="button" onclick={(event) => pick(title, event)}>
								<img src={title.poster} alt="" width="44" height="66" />
								<span><b>{title.name}</b><small>{title.about}</small></span>
							</button>
						</li>
					{/each}
				</ul>
			</div>
		</div>
	</Glass>
</div>

<style>
	.place {
		position: fixed;
		z-index: 20;
		top: 0;
		left: 0;
		will-change: transform;
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
	}
	button {
		all: unset;
		box-sizing: border-box;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}
	button:focus-visible {
		outline: 2px solid #f8fafc;
		outline-offset: -4px;
		border-radius: 999px;
	}
	.tabs {
		position: relative;
		display: flex;
		height: 100%;
		padding: 0 5px;
		box-sizing: border-box;
	}
	.tabs button {
		display: flex;
		flex: none;
		align-items: center;
		justify-content: center;
		overflow: hidden;
	}
	.label {
		overflow: hidden;
		white-space: nowrap;
		font-weight: 550;
		opacity: calc(1 - var(--small, 0) * 1.8);
	}
	@media (max-width: 719px) {
		.tabs button {
			flex-direction: column;
		}
		.label {
			height: calc((1 - var(--small, 0)) * 15px);
			font-size: 11px;
			line-height: 15px;
		}
	}
	@media (min-width: 720px) {
		.label {
			width: calc((1 - var(--small, 0)) * var(--wide));
			margin-left: calc((1 - var(--small, 0)) * 8px);
			font-size: 15px;
		}
	}
	.search {
		position: relative;
		height: 100%;
		overflow: hidden;
		border-radius: inherit;
	}
	.opener {
		position: absolute;
		z-index: 1;
		top: 0;
		left: 0;
		display: grid;
		place-items: center;
	}
	.panel {
		position: absolute;
		top: 0;
		left: 0;
		opacity: 0;
		touch-action: auto;
		will-change: opacity;
	}
	input {
		box-sizing: border-box;
		width: 100%;
		height: 58px;
		padding: 0 20px 0 58px;
		border: 0;
		outline: 0;
		background: none;
		color: inherit;
		font: inherit;
		font-size: 18px;
		appearance: none;
	}
	input::placeholder {
		color: rgb(248 250 252 / 0.75);
	}
	ul {
		margin: 0;
		padding: 0 10px;
		list-style: none;
	}
	li button {
		display: flex;
		width: 100%;
		align-items: center;
		gap: 14px;
		padding: 6px 10px;
		border-radius: 18px;
	}
	li button:hover {
		background: rgb(255 255 255 / 0.1);
	}
	li img {
		border-radius: 8px;
		object-fit: cover;
	}
	li span {
		display: grid;
		gap: 2px;
	}
	small {
		font-size: 13px;
		color: rgb(248 250 252 / 0.85);
	}
</style>
