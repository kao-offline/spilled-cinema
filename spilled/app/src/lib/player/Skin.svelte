<script lang="ts">
	import { onMount, setContext, tick } from 'svelte';
	import { isTv } from '../design/size.ts';
	import { moveFocus, type Direction } from '../remote/spatial.ts';
	import { remoteTarget } from '../remote/receiver.ts';
	import { settings } from '../settings.svelte.ts';
	import Actions, { type Action } from '../ui/Actions.svelte';
	import Button from '../ui/Button.svelte';
	import { INLINE } from '../ui/Choice.svelte';
	import IconButton from '../ui/IconButton.svelte';
	import ListItem from '../ui/ListItem.svelte';
	import Options from '../ui/Options.svelte';
	import PageState from '../ui/PageState.svelte';
	import Sheet from '../ui/Sheet.svelte';
	import type { SourcePlayer } from '../api/types.ts';
	import { audioOption } from '../languages.ts';
	import Cues from './Cues.svelte';
	import CueSettings from './CueSettings.svelte';
	import { FITS } from './fit.ts';
	import Page from './Page.svelte';
	import type { PlayerControls } from './Player.svelte';
	import Timeline from './Timeline.svelte';
	import UpNext from './UpNext.svelte';

	interface Props extends PlayerControls {
		title: string;
		/** "S1 E3 · In Perpetuity" */
		line?: string | undefined;
		next?: { label: string; title: string; image?: string | null | undefined } | undefined;
	}
	let { engine, state: now, screen, toggleFullscreen, back, title, line, next }: Props = $props();

	/** How long the controls stay after the last sign of someone. */
	const STAY = 3200;
	/** The next episode announces itself this many seconds before the end. */
	const ANNOUNCE = 12;

	let root = $state<HTMLElement>();
	let awake = $state(true);
	type Part = 'source' | 'fit' | 'look' | 'speed';
	const PAGES = {
		settings: 'Playback settings',
		source: 'Source',
		fit: 'Screen fit',
		look: 'Subtitle style',
		speed: 'Speed'
	};
	let sheet = $state<'languages' | 'settings' | Part>();
	/** Where a part was opened from, and Back leads. */
	let from = $state<'languages' | 'settings'>('settings');
	function go(part: Part) {
		from = sheet === 'languages' ? 'languages' : 'settings';
		sheet = part;
	}
	// Choices open below their line: a sheet over the picture has no room for another.
	setContext(INLINE, true);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const busy = $derived(now.phase === 'finding' || now.phase === 'loading' || now.buffering || now.switching);
	const broken = $derived(now.phase === 'stuck' || now.phase === 'unavailable');
	/** The source shows its own player, with its own buttons. */
	const page = $derived(now.phase === 'ready' && now.current?.kind === 'page' ? now.current : undefined);
	const shown = $derived(page !== undefined || awake || now.paused || now.phase !== 'ready' || sheet !== undefined);

	function wake() {
		awake = true;
		clearTimeout(timer);
		timer = setTimeout(() => (awake = false), STAY);
	}
	/** A mouse plays and pauses, a finger shows and hides. */
	function tapped(event: MouseEvent) {
		const touch = (event as PointerEvent).pointerType !== 'mouse';
		if (!touch) return engine.toggle();
		if (shown && !now.paused) {
			clearTimeout(timer);
			awake = false;
		} else wake();
	}

	// ----------------------------------------------------------------- a TV's remote

	const focused = () => (root?.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null);
	async function focusControls() {
		wake();
		await tick();
		if (!focused()) root?.querySelector<HTMLElement>('.play button')?.focus({ preventScroll: true });
	}
	/** How often a held button has repeated. The longer, the further it jumps. */
	let held = 0;
	/** While nothing shows, left and right jump, and go on jumping. Then they go from button to button. */
	function arrow(direction: Direction): void {
		const sideways = direction === 'left' || direction === 'right';
		const far = held < 5 ? 10 : held < 15 ? 30 : 60;
		const jump = () => engine.seekBy(direction === 'left' ? -far : far);
		const at = focused();
		if (sheet) return void moveFocus(direction, root);
		if (!shown || !at) {
			if (!sideways) return void focusControls();
			jump();
			wake();
			// On the line, where the next press jumps again.
			return void tick().then(() => root?.querySelector<HTMLElement>('.timeline input')?.focus({ preventScroll: true }));
		}
		wake();
		if (sideways && at.matches('input')) jump();
		else moveFocus(direction, root);
	}
	onMount(() => {
		wake();
		const keys = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as const;
		const key = (event: KeyboardEvent) => {
			wake();
			if (!isTv()) return;
			held = event.repeat ? held + 1 : 0;
			// Menu, on an infrared remote.
			if (event.key === 'ContextMenu' || event.key.toLowerCase() === 'c') {
				event.preventDefault();
				event.stopPropagation();
				if (!event.repeat) sheet = sheet ? undefined : 'languages';
				return;
			}
			// Held down it would play and pause in turns.
			if (event.key === 'Enter' && event.repeat) return event.preventDefault();
			const direction = keys[event.key as keyof typeof keys];
			const ok = event.key === 'Enter' && !focused();
			if (!direction && !ok) return;
			event.preventDefault();
			event.stopPropagation();
			if (direction) return arrow(direction);
			engine.toggle();
			void focusControls();
		};
		// Before the player's own keys, where up and down are for the sound.
		addEventListener('keydown', key, { capture: true });
		const stopRemote = remoteTarget((action) => {
			wake();
			if (action === 'up' || action === 'down' || action === 'left' || action === 'right') arrow(action);
			else if (action === 'confirm' && !focused()) engine.toggle();
			else return false;
			return true;
		});
		if (isTv()) void focusControls();
		return () => {
			clearTimeout(timer);
			removeEventListener('keydown', key, { capture: true });
			stopRemote();
		};
	});

	// ----------------------------------------------------------------- the next episode

	/** The episode someone wants to see to its end. */
	let stayed = $state<string>();
	const announced = $derived(
		now.phase === 'ready' &&
			!page &&
			now.hasNext &&
			next !== undefined &&
			stayed !== next.label &&
			(now.ended || (settings.autoplay && now.duration > 60 && now.duration - now.time <= ANNOUNCE))
	);
	const seconds = $derived(settings.autoplay && !now.ended ? Math.max(1, Math.ceil(now.duration - now.time)) : undefined);
	$effect(() => {
		engine.autoNext = settings.autoplay && (next === undefined || stayed !== next.label);
	});

	// ----------------------------------------------------------------------- choices

	/** A source in few words: its flag, and what is special about it. */
	function about({ id, language, page }: SourcePlayer) {
		const { flag, note } = audioOption(language);
		const failed = now.failed.includes(id);
		return { flag, note: failed ? "Didn't work here" : [note, page === 'ads' && 'Has ads'].filter(Boolean).join(' · ') || undefined };
	}
	const SPEEDS = ['0.5', '0.75', '1', '1.25', '1.5', '2'].map((id) => ({ id, label: `${id}×` }));
	const audio = $derived(
		now.languages.length > 1 || !now.audioTracks.length
			? now.languages.map(audioOption)
			: now.audioTracks.map(({ id, label }) => audioOption({ id: `${id}`, label }))
	);
	const byTrack = $derived(now.languages.length <= 1 && now.audioTracks.length > 0);
	const options = $derived.by((): Action[] => [
		{
			icon: now.muted ? 'volume-x' : 'volume-2',
			label: 'Mute',
			pressed: now.muted,
			onclick: () => engine.setMuted(!now.muted)
		},
		{ icon: 'captions', label: 'Subtitles', expanded: sheet === 'languages', onclick: () => (sheet = 'languages') },
		{ icon: 'languages', label: 'Audio', expanded: sheet === 'languages', onclick: () => (sheet = 'languages') },
		{ icon: 'settings', label: 'Playback settings', expanded: sheet !== undefined && sheet !== 'languages', onclick: () => (sheet = 'settings') },
		...(now.hasNext ? [{ icon: 'skip-forward' as const, label: 'Next', onclick: () => engine.next() }] : []),
		{
			icon: screen.mode === 'off' ? 'maximize' : 'minimize',
			label: 'Fullscreen',
			pressed: screen.mode !== 'off',
			onclick: toggleFullscreen
		}
	]);
	const pageOptions = $derived.by((): Action[] => [
		{ icon: 'layers', label: 'Source', expanded: sheet === 'source', onclick: () => (sheet = 'source') },
		...(now.hasNext ? [{ icon: 'skip-forward' as const, label: 'Next', onclick: () => engine.next() }] : [])
	]);
</script>

<!-- The buttons do everything too. This is the picture itself. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	class={['skin', { shown, covered: sheet !== undefined || announced }]}
	bind:this={root}
	data-phase={now.phase}
	data-mode={screen.mode}
	onpointermove={(e) => e.pointerType === 'mouse' && wake()}
	onfocusin={wake}
>
	{#if page}
		<Page play={page} at={now.startAt} {title} onprogress={(time, duration) => engine.pageAt(time, duration)}>
			{#snippet bar()}
				<IconButton icon="arrow-left" label="Back" onclick={back} />
				<div class="page-name">
					<h1 class="type-card">{title}</h1>
					<p class="type-meta text-muted" role={now.message ? 'alert' : undefined}>{now.message || (now.switching ? 'Finding a source that works…' : line)}</p>
				</div>
				<Actions size="bar" label="Player" actions={pageOptions} />
			{/snippet}
		</Page>
	{:else}
	<div class="picture" onclick={tapped} ondblclick={(e) => (e as MouseEvent).detail === 2 && matchMedia('(hover: hover)').matches && toggleFullscreen()}></div>
	<span class="shade part"></span>

	<div class={['cues', settings.cues.place]} data-cues><Cues lines={now.cues} style={settings.cues} /></div>

	<div class="back part"><IconButton icon="arrow-left" label="Back" onclick={back} /></div>
	<div class="name part">
		<h1 class="type-head">{title}</h1>
		{#if line}<p class="type-body text-muted">{line}</p>{/if}
	</div>

	{#if broken}
		<div class="problem">
			<PageState
				alert={now.phase === 'stuck'}
				title={now.phase === 'stuck' ? "This won't play right now" : 'Nothing to play here'}
				text={now.message}
				state={now.phase === 'stuck' ? 'stuck' : 'not-available'}
				action={now.phase === 'stuck'
					? { label: 'Try again', icon: 'refresh-cw', onclick: () => engine.retry() }
					: { label: 'Go back', icon: 'arrow-left', onclick: back }}
			/>
			{#if now.phase === 'stuck' && now.players.length}
				<Button icon="layers" onclick={() => go('source')}>Choose a source</Button>
			{/if}
		</div>
	{:else}
		<div class="transport part">
			<IconButton size="seek" icon="rotate-ccw" label="Back 10 s" onclick={() => engine.seekBy(-10)} />
			<span class="play">
				<IconButton
					size="play"
					icon={now.paused && now.phase === 'ready' ? 'play' : 'pause'}
					label={now.paused ? 'Play' : 'Pause'}
					{busy}
					onclick={() => engine.toggle()}
				/>
			</span>
			<IconButton size="seek" icon="rotate-cw" label="Forward 10 s" onclick={() => engine.seekBy(10)} />
		</div>
		{#if now.phase !== 'ready'}
			<p class="status type-body" role="status">
				{now.phase === 'finding' ? 'Finding a source that works…' : 'Loading…'}
			</p>
		{/if}
		<div class="timeline part">
			<Timeline time={now.time} duration={now.duration} buffered={now.buffered} onseek={(time) => engine.seek(time)} />
		</div>
		<div class="options part"><Actions size="player" label="Player" actions={options} /></div>

		<div class="offers">
			{#if now.message}<p class="type-label" role="alert">{now.message}</p>{/if}
			{#if now.subtitleError}<p class="type-label" role="alert">{now.subtitleError}</p>{/if}
			{#if now.tapForSound}
				<Button icon="volume-x" onclick={() => engine.setMuted(false)}>Tap for sound</Button>
			{/if}
			{#if now.skip && !announced}<Button icon="skip-forward" onclick={() => engine.skip()}>{now.skip.label}</Button>{/if}
		</div>
	{/if}

	{/if}

	{#if announced && next && !sheet}
		<UpNext {...next} image={next.image} {seconds} onplay={() => engine.next()} oncancel={() => (stayed = next.label)} />
	{/if}

	{#if sheet === 'languages'}
		<Sheet inside title="Audio and subtitles" onclose={() => (sheet = undefined)}>
			{#if audio.length}
				<Options
					label="Audio"
					options={audio}
					selected={byTrack ? `${now.audioTrack}` : (now.language ?? undefined)}
					onselect={(id) => (byTrack ? engine.chooseAudioTrack(Number(id)) : engine.chooseLanguage(id))}
				/>
			{/if}
			<Options
				label="Subtitles"
				options={[{ id: '', label: 'Off' }, ...now.subtitles.map(({ id, label, note, lang }) => ({ id, label, note, flag: lang }))]}
				selected={now.subtitle ?? ''}
				onselect={(id) => engine.chooseSubtitle(id || null)}
			/>
			<ul class="also"><ListItem label="Subtitle style" onclick={() => go('look')} /></ul>
		</Sheet>
	{:else if sheet}
		<Sheet
			inside
			title={PAGES[sheet]}
			onclose={() => (sheet = undefined)}
			onback={sheet === 'settings' ? undefined : () => (sheet = from)}
		>
			{#if sheet === 'settings'}
				<ul>
					{#if now.players.length}
						<ListItem icon="layers" label="Source" value={now.auto ? 'Auto' : now.current?.hostLabel} onclick={() => go('source')} />
					{/if}
					<ListItem icon="maximize" label="Screen fit" value={FITS.find(({ id }) => id === settings.fit)?.label} onclick={() => go('fit')} />
					<ListItem icon="captions" label="Subtitle style" onclick={() => go('look')} />
					<ListItem icon="history" label="Speed" value={`${now.rate}×`} onclick={() => go('speed')} />
					<ListItem
						icon="skip-forward"
						label="Autoplay next episode"
						checked={settings.autoplay}
						onchange={(on) => settings.setAutoplay(on)}
					/>
				</ul>
			{:else if sheet === 'source'}
				<Options
					quiet
					label="Source"
					options={[
						{ id: '', label: 'Auto', note: now.current?.hostLabel },
						...now.players.map((p) => ({
							id: p.id,
							label: p.hostLabel,
							...about(p)
						}))
					]}
					selected={now.auto ? '' : now.current?.id}
					onselect={(id) => (id ? engine.choosePlayer(id) : engine.chooseAuto())}
				/>
			{:else if sheet === 'fit'}
				<Options quiet label="Screen fit" options={FITS} selected={settings.fit} onselect={(id) => settings.setFit(id)} />
			{:else if sheet === 'look'}
				<CueSettings />
			{:else}
				<Options quiet label="Speed" options={SPEEDS} selected={`${now.rate}`} onselect={(id) => engine.setRate(Number(id))} />
			{/if}
		</Sheet>
	{/if}
</div>

<style>
	.skin {
		position: absolute;
		inset: 0;
		overflow: hidden;
		cursor: none;
		text-shadow: var(--text-shadow);
		--side: max(var(--page-margin), env(safe-area-inset-left), env(safe-area-inset-right));
		--foot: calc(var(--player-foot) + env(safe-area-inset-bottom));
	}
	.shown {
		cursor: auto;
	}
	/* Each piece fades by itself: glass inside something see-through loses what is behind it. */
	.shade,
	.name,
	.timeline,
	.part :global(.glass) {
		transition: opacity var(--time-calm);
	}
	.part {
		transition: visibility var(--time-calm);
	}
	.skin:not(.shown) .part {
		visibility: hidden;
	}
	.skin:not(.shown) :is(.shade, .name, .timeline),
	.skin:not(.shown) .part :global(.glass),
	.covered :is(.name, .timeline),
	.covered :is(.transport, .options) :global(.glass) {
		opacity: 0;
	}
	/* Beside something that is open, only the way back stays. */
	.covered :is(.transport, .name, .timeline, .options) {
		visibility: hidden;
	}
	.page-name {
		flex: 1;
		min-width: 0;
	}
	.page-name > * {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.picture,
	.shade {
		position: absolute;
		inset: 0;
	}
	.shade {
		background: var(--shade-player);
		pointer-events: none;
	}
	.back {
		position: absolute;
		top: calc(var(--bar-back-top) + env(safe-area-inset-top));
		left: var(--side);
	}
	.transport {
		position: absolute;
		top: 50%;
		left: 50%;
		display: flex;
		align-items: center;
		gap: var(--player-gap);
		transform: translate(-50%, -50%);
	}
	.status {
		position: absolute;
		top: calc(50% + var(--player-play) / 2 + var(--space-xl));
		right: 0;
		left: 0;
		text-align: center;
		pointer-events: none;
	}
	.problem {
		position: absolute;
		top: 50%;
		left: 50%;
		display: grid;
		justify-items: center;
		gap: var(--space-l);
		width: min(var(--next-width), 100% - 2 * var(--page-margin));
		transform: translate(-50%, -50%);
	}
	.name {
		position: absolute;
		right: var(--side);
		bottom: calc(var(--foot) + var(--player-options-height) + var(--player-name-foot));
		left: var(--side);
		display: grid;
		gap: var(--space-2xs);
		pointer-events: none;
	}
	.timeline {
		position: absolute;
		right: var(--side);
		bottom: calc(var(--foot) + var(--player-options-height) + var(--space-xl));
		left: var(--side);
	}
	.options {
		position: absolute;
		right: 0;
		bottom: var(--foot);
		left: 0;
		display: grid;
		justify-items: center;
		pointer-events: none;
	}
	.options > :global(*) {
		pointer-events: auto;
	}
	.offers {
		position: absolute;
		right: var(--side);
		bottom: calc(var(--foot) + var(--player-options-height) + var(--player-offer-foot));
		display: grid;
		justify-items: end;
		gap: var(--space-m);
	}
	.cues {
		position: absolute;
		right: var(--side);
		bottom: var(--foot);
		left: var(--side);
		pointer-events: none;
		transition: transform var(--time-calm) var(--time-ease);
	}
	.raised {
		bottom: calc(var(--foot) + var(--cue-raise));
	}
	.top {
		top: calc(var(--foot) + env(safe-area-inset-top));
		bottom: auto;
	}
	.also {
		margin-top: var(--space-m);
	}
	/* Clear of the way back and the name. */
	.shown .top {
		transform: translateY(calc(var(--bar-back-top) + var(--round-size)));
	}
	.shown .cues:not(.top) {
		transform: translateY(calc(-1 * (var(--player-options-height) + var(--player-cue-foot))));
	}
	/* A phone on its side: everything along the top, only the line at the bottom. */
	@container player (max-height: 479px) {
		.skin {
			--player-options-height: var(--player-small-options);
			--player-option: var(--player-small-option);
			--round-size: var(--player-small-round);
			--player-play: var(--player-small-play);
			--player-seek: var(--player-small-seek);
			--player-gap: var(--player-small-gap);
			--bar-back-top: var(--player-small-top);
			--side: max(var(--player-small-side), env(safe-area-inset-left), env(safe-area-inset-right));
			--foot: calc(var(--space-s) + env(safe-area-inset-bottom));
		}
		.name {
			top: calc(var(--bar-back-top) + env(safe-area-inset-top));
			right: auto;
			bottom: auto;
			left: calc(var(--side) + var(--round-size) + var(--space-l));
			max-width: 45%;
			gap: 0;
		}
		.name :is(h1, p) {
			overflow: hidden;
			font: var(--type-card);
			text-overflow: ellipsis;
			white-space: nowrap;
		}
		.name p {
			font: var(--type-meta);
		}
		.options {
			top: calc(var(--bar-back-top) + env(safe-area-inset-top));
			right: var(--side);
			bottom: auto;
			left: auto;
		}
		.timeline {
			bottom: var(--foot);
		}
		.offers {
			bottom: calc(var(--foot) + var(--space-2xl) + var(--space-xl));
		}
		.shown .cues:not(.top) {
			transform: translateY(calc(-1 * (var(--space-2xl) + var(--space-xl))));
		}
	}
</style>
