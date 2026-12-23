<script lang="ts">
	import type { PlayerControls } from './Player.svelte';

	/** Bare controls for every player function, until the approved skin replaces them. */
	let { engine, state, screen, filled, toggleFullscreen, toggleFill, back }: PlayerControls = $props();
	const clock = (s: number) =>
		`${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
</script>

<div data-phase={state.phase} data-mode={screen.mode}>
	<button type="button" onclick={back}>Back</button>
	{#if state.phase === 'finding'}<p role="status">Finding a source that works…</p>{/if}
	{#if state.phase === 'loading'}<p role="status">Loading…</p>{/if}
	{#if state.phase === 'unavailable'}<p data-state="not-available">{state.message}</p>
	{:else if state.message}<p role="alert">{state.message}</p>{/if}
	{#if state.phase === 'stuck'}
		<button type="button" onclick={() => engine.retry()}>Try again</button>
	{/if}

	<button type="button" onclick={() => engine.toggle()}>{state.paused ? 'Play' : 'Pause'}</button>
	<button type="button" onclick={() => engine.seekBy(-10)}>Back 10 s</button>
	<button type="button" onclick={() => engine.seekBy(10)}>Forward 10 s</button>
	<input
		type="range"
		aria-label="Position"
		min="0"
		max={state.duration || 1}
		step="any"
		value={state.time}
		oninput={(e) => engine.seek(e.currentTarget.valueAsNumber)}
	/>
	<output>{clock(state.time)} / {clock(state.duration)}</output>
	{#if state.skip}<button type="button" onclick={() => engine.skip()}>{state.skip.label}</button>{/if}
	{#if state.hasNext}<button type="button" onclick={() => engine.next()}>Next</button>{/if}
	{#if state.tapForSound}
		<button type="button" onclick={() => engine.setMuted(false)}>Tap for sound</button>
	{/if}
	<button type="button" aria-pressed={state.muted} onclick={() => engine.setMuted(!state.muted)}>Mute</button>
	<button type="button" onclick={toggleFullscreen}>Fullscreen</button>
	<button type="button" aria-pressed={filled} onclick={toggleFill}>Fill</button>

	{#if state.languages.length > 1}
		<label>
			Audio
			<select value={state.language} onchange={(e) => engine.chooseLanguage(e.currentTarget.value)}>
				{#each state.languages as l (l.id)}<option value={l.id}>{l.label}</option>{/each}
			</select>
		</label>
	{/if}
	{#if state.subtitles.length}
		<label>
			Subtitles
			<select
				value={state.subtitle ?? ''}
				onchange={(e) => engine.chooseSubtitle(e.currentTarget.value || null)}
			>
				<option value="">Off</option>
				{#each state.subtitles as s (s.id)}<option value={s.id}>{s.label}</option>{/each}
			</select>
		</label>
	{/if}
	{#if state.subtitleError}<p role="alert">{state.subtitleError}</p>{/if}
	{#if state.players.length}
		<fieldset>
			<legend>Source</legend>
			<button type="button" aria-pressed={state.auto} onclick={() => engine.chooseAuto()}>Auto</button>
			{#each state.players as p (p.id)}
				<button
					type="button"
					aria-pressed={p.id === state.current?.id}
					onclick={() => engine.choosePlayer(p.id)}
				>
					{p.hostLabel}, {p.language.label}{state.failed.includes(p.id) ? ' (failed)' : ''}
				</button>
			{/each}
		</fieldset>
	{/if}
	<div data-cues>{#each state.cues as cue, i (i)}<p>{cue}</p>{/each}</div>
</div>
