<script lang="ts">
	import { onMount, tick } from 'svelte';
	import Glass from '#lib/glass/Glass.svelte';
	import { backdrop, openLayer, shadeStyle, type Shade } from '#lib/glass/backdrop.ts';
	import { FEEL, Spring, animate, reducedMotion } from '#lib/glass/spring.ts';
	import Icon from './Icon.svelte';
	import type { Title } from './media.ts';

	/**
	 * The poster flies to its place in its page. While it does, only transforms and opacities
	 * change, which the graphics chip can do alone. The wide picture comes once it has landed.
	 */
	interface Props {
		title: Title;
		from: HTMLElement;
		onclosing: () => void;
		onclosed: () => void;
	}
	let { title, from, onclosing, onclosed }: Props = $props();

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
	let ground = $state<HTMLElement>();
	let poster = $state<HTMLElement>();
	let hero = $state<HTMLElement>();
	let picture = $state<HTMLImageElement>();
	let cover = $state<HTMLElement>();
	let words = $state<HTMLElement>();
	let actions = $state<HTMLElement>();
	let fade = $state<HTMLElement>();
	let back = $state<HTMLElement>();
	const open = new Spring(0, FEEL.grow);
	const wide = new Spring(0, FEEL.smooth);
	const within = (value: number) => Math.min(1, Math.max(0, value));
	const mix = (a: number, b: number, part: number) => a + (b - a) * part;

	/** From the poster's own place to the one it came from. Read once, not every frame. */
	let away = { x: 0, y: 0, scale: 1, round: 0 };
	function measure() {
		if (!poster) return;
		const start = from.getBoundingClientRect();
		const scale = start.width / poster.offsetWidth;
		const round = parseFloat(getComputedStyle(from).borderTopLeftRadius) || 0;
		away = { x: start.left - poster.offsetLeft, y: start.top - poster.offsetTop, scale, round };
	}

	onMount(() => {
		const before = document.activeElement as HTMLElement | null;
		document.documentElement.style.overflow = 'hidden';
		measure();
		from.style.visibility = 'hidden';
		let gone = false;
		// Never waits for a picture that is still on its way: it fades in when it is there.
		picture?.decode().then(
			() => {
				if (gone) return;
				decoded = true;
				animate(step);
			},
			() => undefined
		);
		go(1);
		const resized = () => {
			phone = innerWidth < 720;
			void tick().then(() => {
				measure();
				animate(step);
			});
		};
		addEventListener('resize', resized);
		back?.querySelector('button')?.focus({ preventScroll: true });
		return () => {
			gone = true;
			openLayer(1);
			from.style.visibility = '';
			document.documentElement.style.overflow = '';
			removeEventListener('resize', resized);
			before?.focus({ preventScroll: true });
		};
	});

	let decoded = false;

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
	export function close() {
		if (!open.target) return;
		document.documentElement.style.overflow = '';
		onclosing();
		go(0);
	}

	function step(seconds: number): boolean {
		if (!sheet || !ground || !poster) return false;
		const moving = open.step(seconds);
		if (!moving && open.target === 0) {
			onclosed();
			return false;
		}
		const part = open.value;
		const shown = within(part);
		const landed = part > 0.97 && open.target === 1;
		wide.target = landed && decoded ? 1 : 0;
		// Leaves faster than it comes, or two pages would show through each other.
		wide.feel = wide.target ? FEEL.smooth : [1600, 80];
		const fading = wide.step(seconds, 0.004);
		openLayer(1, landed ? undefined : part > 0.5);
		sheet.style.pointerEvents = open.target ? '' : 'none';
		ground.style.opacity = `${within(part * 1.4)}`;

		const scale = mix(away.scale, 1, part);
		poster.style.transform = `translate(${away.x * (1 - part)}px, ${away.y * (1 - part)}px) scale(${scale})`;
		// On a desktop the corners are as round here as there, as good as.
		if (cover) cover.style.borderRadius = phone ? `${Math.max(0, mix(away.round, 0, part)) / scale}px` : '';
		if (hero) hero.style.opacity = `${within(wide.value)}`;
		// The glass itself grows: at less than full opacity it has nothing to look through.
		const late = within((part - 0.5) * 2);
		if (words) words.style.opacity = `${late}`;
		if (actions) actions.style.transform = late < 1 ? `scale(${late})` : 'none';
		if (back) back.style.transform = shown < 1 ? `scale(${shown})` : 'none';
		if (fade) fade.style.opacity = `${shown}`;
		return moving || fading;
	}

	/** What of the wide picture hasn't come yet is as dark as the page. */
	const heroShade = () => HERO_SHADE.map(([at, dark]) => [at, 1 - (1 - dark) * within(wide.value)] as const);
</script>

<svelte:window onkeydown={(event) => event.key === 'Escape' && close()} />

<div class="sheet" bind:this={sheet} role="dialog" aria-modal="true" aria-label={title.name} {@attach backdrop(1)}>
	<div class="ground" bind:this={ground}></div>
	{#if !phone}
		<div class="hero" bind:this={hero}>
			<img src={title.hero} bind:this={picture} alt="" decoding="async" {@attach backdrop(1, heroShade)} />
			<div class="shade" style:background={shadeStyle(HERO_SHADE)}></div>
		</div>
	{/if}
	<div class="poster" bind:this={poster}>
		<img src={title.poster} alt="" bind:this={cover} {@attach backdrop(1, phone ? POSTER_SHADE : undefined)} />
		{#if phone}<div class="fade" bind:this={fade} style:background={shadeStyle(POSTER_SHADE)}></div>{/if}
	</div>
	<div class="text">
		<div class="words" bind:this={words}>
			<h2>{title.name}</h2>
			<p>{title.about}</p>
			<p class="long">Someone leaves home to look for a friend, and finds the way back is longer than the way there.</p>
		</div>
		<div class="actions" bind:this={actions}>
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
	}
	.ground,
	.hero,
	.hero img,
	.shade,
	.fade {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.ground {
		background: #07080c;
	}
	.ground,
	.hero,
	.fade,
	.words {
		opacity: 0;
		will-change: opacity;
	}
	.poster {
		position: absolute;
		bottom: 130px;
		left: clamp(40px, 8vw, 120px);
		width: 280px;
		aspect-ratio: 2 / 3;
		transform-origin: 0 0;
		will-change: transform;
	}
	.poster img {
		display: block;
		width: 100%;
		height: 100%;
		border-radius: 18px;
	}
	/* A little over the edges, where a line of the picture would show while it settles. */
	.fade {
		inset: 0 -2px -2px;
		width: auto;
		height: auto;
	}
	.text {
		position: absolute;
		bottom: 130px;
		left: calc(clamp(40px, 8vw, 120px) + 320px);
		max-width: 520px;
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
		transform: scale(0);
		transform-origin: 0 50%;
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
		.poster {
			inset: 0 0 auto;
			width: auto;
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
