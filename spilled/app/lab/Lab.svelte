<script lang="ts">
	import { onMount } from 'svelte';
	import Glass from '#lib/glass/Glass.svelte';
	import { backdrop, shadeStyle } from '#lib/glass/backdrop.ts';
	import { LEVELS } from '#lib/glass/frames.ts';
	import { SHADES } from '#lib/glass/material.ts';
	import { quality, type Engine } from '#lib/glass/quality.svelte.ts';
	import { animate, watchFrames } from '#lib/glass/spring.ts';
	import Bar, { type Tab } from './Bar.svelte';
	import Icon from './Icon.svelte';
	import { clip, titles, type Title } from './media.ts';
	import TitleSheet from './TitleSheet.svelte';

	/** Settles the material and the motion. It isn't a design for any screen. */
	let open = $state.raw<{ title: Title; from: HTMLElement }>();
	/** On its way back. The page can be used again from that moment on. */
	let closing = $state(false);
	const show = (title: Title, from: HTMLElement) => {
		closing = false;
		open = { title, from };
	};
	let readout = $state('');
	const rows = [titles.slice(0, 6), titles.slice(6), [...titles].reverse().slice(0, 6)];

	onMount(() => {
		const stop = quality.start();
		// Scrolling counts as movement, so slow frames there count too.
		let quiet = 0;
		const scrolling = () => {
			quiet = performance.now() + 150;
			animate((_, now) => now < quiet);
		};
		addEventListener('scroll', scrolling, { passive: true });
		let gaps: number[] = [];
		const unwatch = watchFrames((gap) => {
			gaps.push(gap);
			if (gaps.length < 30) return;
			gaps.sort((a, b) => a - b);
			readout = `${gaps[15]!.toFixed(1)} ms, worst ${gaps[29]!.toFixed(0)}`;
			gaps = [];
		});
		return () => {
			stop();
			unwatch();
			removeEventListener('scroll', scrolling);
		};
	});

	const tapped = (title: Title, event: MouseEvent) => {
		const from = (event.currentTarget as HTMLElement).querySelector('img');
		if (from) show(title, from);
	};
	/** Only to try the dock out: what is in it, and where it is, comes with the design. */
	const TABS: Tab[] = [
		{ id: 'home', label: 'Home' },
		{ id: 'explore', label: 'Explore' },
		{ id: 'vault', label: 'Vault' },
		{ id: 'downloads', label: 'Downloads' }
	];
	let dock = $state<'top' | 'bottom'>('top');
	const engines: Engine[] = ['filter', 'shader'];
</script>

<svelte:head><title>Glass lab</title></svelte:head>

{#if titles.length}
	<main inert={Boolean(open) && !closing}>
		<section class="tall">
			<img class="fill" src={titles[0]?.hero} alt="" {@attach backdrop(0, SHADES.banner)} />
			<div class="shade" style:background={shadeStyle(SHADES.banner)}></div>
			<div class="over">
				<h1>{titles[0]?.name}</h1>
				<p>{titles[0]?.about}</p>
				<div class="actions">
					<Glass as="button"><span class="action"><Icon name="play" />Play</span></Glass>
					<Glass as="button" aria-label="Add to vault"><span class="round"><Icon name="plus" /></span></Glass>
				</div>
			</div>
		</section>
		{#each rows as row, n (n)}
			{#if n === 1 && clip}
				<section class="tall" id="video">
					<video class="fill" src={clip} muted loop autoplay playsinline {@attach backdrop()}></video>
				</section>
			{/if}
			<section class="row">
				<h2>{['Tonight', 'Animals and others', 'Once more'][n]}</h2>
				<div class="posters">
					{#each row as title (title.id)}
						<button type="button" aria-label={title.name} onclick={(event) => tapped(title, event)}>
							<img src={title.poster} alt="" width="160" height="240" {@attach backdrop()} />
						</button>
					{/each}
				</div>
			</section>
		{/each}
		<section class="tall">
			<img class="fill" src={titles[1]?.hero} alt="" {@attach backdrop()} />
		</section>
		<footer>
			Pictures and clip: Sintel and Big Buck Bunny, © Blender Foundation, CC BY 3.0. The titles are made up. The
			droplet comes from liquid-gooey, MIT, © 2026 Jakub.
		</footer>
	</main>
	{#key open}
		{#if open}
			<TitleSheet {...open} onclosing={() => (closing = true)} onclosed={() => (open = undefined)} />
		{/if}
	{/key}
	<Bar tabs={TABS} at={{ phone: 'bottom', desktop: dock }} onopen={show} />
{:else}
	<p>No pictures yet. Run <code>npm run lab:media</code> and reload.</p>
{/if}

<!-- Deliberately not glass. -->
<form class="lab" aria-label="Glass quality">
	<select aria-label="Level" value={quality.forced ?? ''} onchange={(event) => quality.force(LEVELS.find((level) => level === event.currentTarget.value))}>
		<option value="">Auto ({quality.level})</option>
		{#each LEVELS as level (level)}<option value={level}>{level}</option>{/each}
	</select>
	<select aria-label="Engine" bind:value={quality.engine} disabled={quality.level !== 'full'}>
		{#each engines as engine (engine)}<option>{engine}</option>{/each}
	</select>
	<select aria-label="Dock on a desktop" class="wide" bind:value={dock}>
		<option value="top">dock at the top</option>
		<option value="bottom">dock at the bottom</option>
	</select>
	<output>{readout}</output>
</form>

<style>
	:global(html) {
		background: #07080c;
	}
	:global(body) {
		margin: 0;
	}
	main,
	.lab,
	:global(.sheet),
	:global(.place) {
		color: #f8fafc;
		font: 16px/1.4 system-ui, sans-serif;
	}
	.tall {
		position: relative;
		height: 88svh;
		overflow: hidden;
	}
	.fill {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.shade {
		position: absolute;
		inset: 0;
	}
	.over {
		position: absolute;
		inset: auto 0 0;
		padding: 0 20px 110px;
	}
	h1 {
		margin: 0;
		font-size: clamp(44px, 8vw, 92px);
		line-height: 1;
		letter-spacing: -0.03em;
	}
	.over p {
		margin: 10px 0 0;
	}
	.actions {
		display: flex;
		gap: 12px;
		margin-top: 20px;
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
	.row {
		padding: 28px 0;
	}
	h2 {
		margin: 0 20px 14px;
		font-size: 20px;
	}
	.posters {
		display: flex;
		gap: 12px;
		overflow-x: auto;
		padding: 0 20px;
		scrollbar-width: none;
	}
	.posters button {
		flex: none;
		padding: 0;
		border: 0;
		background: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}
	.posters img {
		display: block;
		border-radius: 14px;
	}
	footer {
		padding: 24px 20px 130px;
		font-size: 13px;
		color: rgb(248 250 252 / 0.7);
	}
	@media (min-width: 720px) {
		.over,
		footer {
			padding-inline: clamp(40px, 8vw, 120px);
		}
		.posters {
			padding-inline: clamp(40px, 8vw, 120px);
			gap: 18px;
		}
		h2 {
			margin-inline: clamp(40px, 8vw, 120px);
		}
		.posters img {
			width: 200px;
			height: 300px;
		}
	}
	.lab {
		position: fixed;
		z-index: 30;
		top: 10px;
		left: 50%;
		display: flex;
		gap: 6px;
		align-items: center;
		padding: 5px 10px 5px 5px;
		border-radius: 12px;
		background: #1f222d;
		translate: -50%;
	}
	.lab select {
		appearance: none;
		padding: 0 10px;
		font: 13px system-ui, sans-serif;
		height: 30px;
		border: 0;
		border-radius: 8px;
		background: #353948;
		color: inherit;
	}
	output {
		min-width: 128px;
		font-size: 12px;
		font-variant-numeric: tabular-nums;
	}
	@media (max-width: 719px) {
		.lab .wide {
			display: none;
		}
	}
	@media (min-width: 720px) {
		.lab {
			top: auto;
			bottom: 14px;
			left: 14px;
			translate: none;
		}
	}
</style>
