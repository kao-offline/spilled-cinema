<script lang="ts" module>
	/** Everything a skin needs. The engine and the screen do the work. */
	export type PlayerControls = {
		engine: import('./engine.ts').PlayerEngine;
		state: import('./engine.ts').PlayerState;
		screen: import('./screen.ts').ScreenState;
		filled: boolean;
		toggleFullscreen(): void;
		toggleFill(): void;
		back(): void;
	};
</script>

<script lang="ts">
	import { onMount, untrack, type Snippet } from 'svelte';
	import { currentSize } from '../design/size.ts';
	import { SHADES } from '../design/theme.ts';
	import { backdrop } from '../glass/backdrop.ts';
	import { getPref, setPref } from '../prefs.ts';
	import { remoteTarget, reportToRemote } from '../remote/receiver.ts';
	import { isTouch } from './device.ts';
	import { playerVideo } from './element.ts';
	import { PlayerEngine, type EngineEvents, type Item } from './engine.ts';
	import { memory } from './item.ts';
	import { mediaSession, playerKey, type NowPlaying } from './keys.ts';
	import { fills, onPinch, PlayerScreen, type FitChoice, type ScreenState } from './screen.ts';

	type Props = {
		item: Item | undefined;
		now: NowPlaying;
		onprogress: EngineEvents['progress'];
		onnext: () => void;
		onback: () => void;
		controls: Snippet<[PlayerControls]>;
	};
	let { item, now, onprogress, onnext, onback, controls }: Props = $props();

	let root: HTMLElement;
	let engine = $state.raw<PlayerEngine>();
	let screen: PlayerScreen | undefined;
	let playing = $state.raw<import('./engine.ts').PlayerState>();
	let view = $state.raw<ScreenState>({ mode: 'off', turned: false, landscape: false });
	let fit = $state<FitChoice>('auto');
	let touch = $state(false);
	const filled = $derived(fills(fit, touch, view.landscape));

	const fill = (on: boolean) => {
		fit = on ? 'fill' : 'fit';
		setPref('spilled-fit', fit);
	};
	const back = () => {
		// Escape and Back leave fullscreen first.
		if (view.mode !== 'off') void screen?.exit();
		else onback();
	};

	onMount(() => {
		const video = playerVideo();
		root.prepend(video);
		// Glass lies on it.
		const uncover = backdrop(0, () => SHADES.player[['phone', 'desktop', 'tv'].indexOf(currentSize())]!)(video);
		touch = isTouch();
		fit = (getPref('spilled-fit') as FitChoice | null) ?? 'auto';
		const player = new PlayerEngine(
			video,
			{ progress: (t, d, settled) => onprogress(t, d, settled), next: () => onnext() },
			{ memory }
		);
		engine = player;
		const unsubscribe = player.subscribe((state) => (playing = state));
		screen = new PlayerScreen(root, (state) => (view = state));
		const stopPinch = onPinch(root, fill);

		const abort = new AbortController();
		const { signal } = abort;
		const fullscreen = () => screen?.toggle();
		window.addEventListener('keydown', (e) => playerKey(e, player, { fullscreen, back }), { signal });
		// The system's own video player and picture-in-picture draw the subtitles.
		const native = (on: boolean) => () => player.nativeSubtitles(on);
		for (const [type, on] of [
			['webkitbeginfullscreen', true],
			['webkitendfullscreen', false],
			['enterpictureinpicture', true],
			['leavepictureinpicture', false]
		] as const) {
			video.addEventListener(type, native(on), { signal });
		}
		// The status bar of a phone runs into the black around the picture.
		const theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
		const color = theme?.content;
		if (theme) theme.content = '#000000';

		const stopRemote = remoteTarget((action) => {
			const run = {
				playPause: () => player.toggle(),
				seekBack: () => player.seekBy(-10),
				seekForward: () => player.seekBy(30),
				mute: () => player.setMuted(!video.muted),
				captions: () => player.toggleSubtitles(),
				volumeUp: () => player.setVolume(video.volume + 0.1),
				volumeDown: () => player.setVolume(video.volume - 0.1),
				next: () => player.next(),
				fullscreen,
				back
			}[action as string];
			run?.();
			return run !== undefined;
		});

		return () => {
			abort.abort();
			stopPinch();
			stopRemote();
			unsubscribe();
			screen?.destroy();
			uncover?.();
			player.destroy();
			video.remove();
			if (theme && color) theme.content = color;
		};
	});

	// The key tells episodes apart. New data about the same one must not restart it.
	const key = $derived(item?.key);
	let loaded: string | undefined;
	$effect(() => {
		if (!engine || !item || key === loaded) return;
		loaded = key;
		engine.load(item);
	});
	$effect(() => (engine ? mediaSession(engine, now) : undefined));

	$effect(() => engine?.setHasNext(item?.hasNext ?? false));

	// The phone remote hears about every start, stop and a few seconds of progress.
	const beat = $derived(
		playing?.phase === 'ready' && `${playing.paused}:${Math.floor(playing.time / 5)}`
	);
	$effect(() => {
		if (!beat) return;
		const { paused, time, duration } = untrack(() => playing!);
		reportToRemote({ title: now.title, episode: now.context ?? '', playing: !paused, time, duration });
	});
</script>

<!-- The video element goes in first, below whatever the skin draws. -->
<section
	bind:this={root}
	aria-label="Player"
	style:--player-fit={filled ? 'cover' : 'contain'}
>
	{#if engine && playing}
		{@render controls({
			engine,
			state: playing,
			screen: view,
			filled,
			toggleFullscreen: () => screen?.toggle(),
			toggleFill: () => fill(!filled),
			back
		})}
	{/if}
</section>

<style>
	section {
		position: relative;
		width: 100%;
		height: 100dvh;
		overflow: hidden;
		background: var(--screen);
		container: player / size;
	}
	section > :global(video) {
		display: block;
		width: 100%;
		height: 100%;
		background: var(--screen);
		object-fit: var(--player-fit);
	}
</style>
