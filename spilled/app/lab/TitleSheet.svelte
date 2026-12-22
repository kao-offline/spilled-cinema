<script lang="ts">
	import { onMount } from 'svelte';
	import Glass from '#lib/glass/Glass.svelte';
	import { backdrop, openLayer, shadeStyle, type Shade } from '#lib/glass/backdrop.ts';
	import { FEEL, Spring, animate, reducedMotion } from '#lib/glass/spring.ts';
	import Icon from './Icon.svelte';
	import type { Title } from './media.ts';

	/** The poster grows into its page: one spring moves the opening and the poster together. */
	let { title, from, onclosed }: { title: Title; from: HTMLElement; onclosed: () => void } = $props();

	const HERO_SHADE: Shade = [
		[0, 0.1],
		[0.45, 0.35],
		[1, 0.92]
	];
	/** On a phone the poster is the top of the page, and runs out into its text. */
	const POSTER_SHADE: Shade = [
		[0.45, 0],
		[0.72, 0.6],
		[1, 1]
	];
	let phone = $state(innerWidth < 720);

	let sheet = $state<HTMLElement>();
	let slot = $state<HTMLElement>();
	let poster = $state<HTMLElement>();
	let hero = $state<HTMLElement>();
	let text = $state<HTMLElement>();
	let fade = $state<HTMLElement>();
	let back = $state<HTMLElement>();
	let round = 0;
	let endRound = 0;
	const radiusOf = (element: HTMLElement) => parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
	const open = new Spring(0, FEEL.grow);
	const mix = (a: number, b: number, part: number) => a + (b - a) * part;

	onMount(() => {
		const before = document.activeElement as HTMLElement | null;
		from.style.visibility = 'hidden';
		round = radiusOf(from);
		endRound = radiusOf(slot!);
		document.documentElement.style.overflow = 'hidden';
		go(1);
		const resized = () => {
			phone = innerWidth < 720;
			if (slot) endRound = radiusOf(slot);
			animate(step);
		};
		addEventListener('resize', resized);
		back?.querySelector('button')?.focus({ preventScroll: true });
		return () => {
			openLayer(1);
			from.style.visibility = '';
			document.documentElement.style.overflow = '';
			removeEventListener('resize', resized);
			before?.focus({ preventScroll: true });
		};
	});

	function go(target: number) {
		open.target = target;
		if (reducedMotion() && sheet) {
			open.jump(target);
			const fade = sheet.animate({ opacity: target ? [0, 1] : [1, 0] }, { duration: 140, fill: 'both' });
			if (!target) {
				void fade.finished.then(onclosed);
				return;
			}
		}
		animate(step);
	}
	/** Works at any moment, also half way open. */
	export const close = () => go(0);

	function step(seconds: number): boolean {
		if (!sheet || !slot || !poster) return false;
		const moving = open.step(seconds);
		if (!moving && open.target === 0) {
			onclosed();
			return false;
		}
		const part = open.value;
		const start = from.getBoundingClientRect();
		const end = slot.getBoundingClientRect();

		const cut = [
			mix(start.top, 0, part),
			mix(innerWidth - start.right, 0, part),
			// The bottom follows the poster first, and reaches the end of the page last.
			innerHeight - Math.max(mix(start.bottom, end.bottom, part), mix(start.bottom, innerHeight, part ** 3)),
			mix(start.left, 0, part)
		];
		const [top = 0, right = 0, bottom = 0, left = 0] = cut;
		openLayer(1, moving ? { top, left, right: innerWidth - right, bottom: innerHeight - bottom } : undefined);
		const sheetRound = mix(round, 0, Math.min(1, part)) + Math.sin(Math.PI * Math.min(1, Math.max(0, part))) * 26;
		sheet.style.clipPath = part >= 1 && !moving ? '' : `inset(${cut.map((edge) => `${edge.toFixed(2)}px`).join(' ')} round ${Math.max(0, sheetRound)}px)`;
		sheet.style.pointerEvents = open.target ? '' : 'none';

		const scale = mix(start.width, end.width, part) / end.width;
		poster.style.width = `${end.width}px`;
		poster.style.transform = `translate(${mix(start.left, end.left, part)}px, ${mix(start.top, end.top, part)}px) scale(${scale})`;
		poster.style.borderRadius = `${Math.max(0, mix(round, endRound, part)) / scale}px`;
		const shown = Math.min(1, Math.max(0, part));
		if (hero) hero.style.transform = `scale(${1.1 - shown * 0.1})`;
		// Below full opacity the glass in it has nothing to look through.
		if (text) text.style.opacity = shown < 1 ? `${(shown - 0.5) * 2}` : '1';
		if (back) back.style.transform = `scale(${shown})`;
		if (fade) fade.style.opacity = `${shown}`;
		return moving;
	}
</script>

<svelte:window onkeydown={(event) => event.key === 'Escape' && close()} />

<div class="sheet" bind:this={sheet} role="dialog" aria-modal="true" aria-label={title.name} {@attach backdrop(1)}>
	<img class="hero" bind:this={hero} src={title.hero} alt="" decoding="async" {@attach backdrop(1, HERO_SHADE)} />
	<div class="shade" style:background={shadeStyle(HERO_SHADE)}></div>
	<div class="slot" bind:this={slot}></div>
	<div class="poster" bind:this={poster}>
		<img src={title.poster} alt="" {@attach backdrop(1, phone ? POSTER_SHADE : undefined)} />
		{#if phone}<div class="fade" bind:this={fade} style:background={shadeStyle(POSTER_SHADE)}></div>{/if}
	</div>
	<div class="text" bind:this={text}>
		<h2>{title.name}</h2>
		<p>{title.about}</p>
		<p class="long">Someone leaves home to look for a friend, and finds the way back is longer than the way there.</p>
		<div class="actions">
			<Glass as="button"><span class="action"><Icon name="play" />Play</span></Glass>
			<Glass as="button" aria-label="Add to vault"><span class="round"><Icon name="plus" /></span></Glass>
		</div>
	</div>
	<div class="back" bind:this={back}>
		<Glass as="button" aria-label="Back" onclick={close}>
			<span class="round"><Icon name="back" /></span>
		</Glass>
	</div>
</div>

<style>
	.sheet {
		position: fixed;
		z-index: 10;
		inset: 0;
		overflow: hidden;
		background: #07080c;
	}
	.hero,
	.shade {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.hero {
		will-change: transform;
	}
	.slot {
		position: absolute;
		bottom: 130px;
		left: clamp(40px, 8vw, 120px);
		width: 280px;
		aspect-ratio: 2 / 3;
		border-radius: 18px;
	}
	.poster {
		position: absolute;
		top: 0;
		left: 0;
		overflow: hidden;
		aspect-ratio: 2 / 3;
		transform-origin: 0 0;
		will-change: transform;
	}
	.poster img {
		display: block;
		width: 100%;
		height: 100%;
	}
	.fade {
		position: absolute;
		inset: 0;
		opacity: 0;
		will-change: opacity;
	}
	.text {
		position: absolute;
		bottom: 130px;
		left: calc(clamp(40px, 8vw, 120px) + 320px);
		max-width: 520px;
		opacity: 0;
	}
	h2 {
		margin: 0;
		font-size: clamp(34px, 5vw, 64px);
		line-height: 1.05;
		letter-spacing: -0.02em;
		text-wrap: balance;
	}
	p {
		margin: 10px 0 0;
		color: rgb(248 250 252 / 0.86);
	}
	.long {
		font-size: 17px;
		line-height: 1.5;
	}
	.actions {
		display: flex;
		gap: 12px;
		margin-top: 22px;
	}
	.action,
	.round {
		display: flex;
		height: 52px;
		align-items: center;
		justify-content: center;
		gap: 8px;
		font-weight: 600;
	}
	.action {
		padding: 0 26px 0 20px;
	}
	.round {
		width: 52px;
	}
	.back {
		position: absolute;
		top: 16px;
		left: 16px;
		transform: scale(0);
	}
	@media (max-width: 719px) {
		.hero,
		.shade {
			display: none;
		}
		.slot {
			inset: 0 0 auto;
			width: auto;
			border-radius: 0;
		}
		.text {
			right: 20px;
			bottom: 104px;
			left: 20px;
		}
		.back {
			top: 62px;
		}
	}
</style>
