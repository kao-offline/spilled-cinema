<script lang="ts">
	/** Where the film is, how far it has loaded, and what is left of it. */
	interface Props {
		time: number;
		duration: number;
		buffered: number;
		onseek: (time: number) => void;
	}
	let { time, duration, buffered, onseek }: Props = $props();
	/** Under a finger. The film only jumps when it lets go. */
	let moving = $state<number>();
	const at = $derived(moving ?? time);
	const part = (seconds: number) => `${duration > 0 ? Math.min(100, (seconds / duration) * 100) : 0}%`;

	function clock(seconds: number): string {
		const all = Math.max(0, Math.floor(seconds));
		const [h, m, s] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, all % 60];
		const two = (n: number) => String(n).padStart(2, '0');
		return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
	}
</script>

<div>
	<input
		type="range"
		aria-label="Position"
		aria-valuetext={`${clock(at)} of ${clock(duration)}`}
		min="0"
		max={duration || 1}
		step="any"
		value={at}
		disabled={!duration}
		style:--at={part(at)}
		style:--loaded={part(Math.max(buffered, at))}
		oninput={(e) => (moving = e.currentTarget.valueAsNumber)}
		onchange={(e) => {
			onseek(e.currentTarget.valueAsNumber);
			moving = undefined;
		}}
	/>
	<p class="type-small"><span>{clock(at)}</span><span>-{clock(duration - at)}</span></p>
</div>

<style>
	div {
		--knob: var(--timeline-knob);
	}
	input {
		display: block;
		width: calc(100% + var(--knob));
		height: var(--space-xl);
		margin-inline: calc(-0.5 * var(--knob));
		appearance: none;
		cursor: pointer;
		touch-action: none;
		border-radius: var(--pill);
	}
	/* The line is the input's own background, so both browsers draw the same. */
	input::-webkit-slider-runnable-track {
		height: var(--timeline-height);
		margin-inline: calc(0.5 * var(--knob));
		border-radius: var(--pill);
		background: linear-gradient(
			to right,
			var(--fill) var(--at),
			var(--loaded-track) var(--at) var(--loaded),
			var(--track) var(--loaded)
		);
	}
	input::-webkit-slider-thumb {
		width: var(--knob);
		height: var(--knob);
		margin-top: calc((var(--timeline-height) - var(--knob)) / 2);
		appearance: none;
		border-radius: var(--pill);
		background: var(--fill);
	}
	input::-moz-range-track {
		height: var(--timeline-height);
		border-radius: var(--pill);
		background: linear-gradient(
			to right,
			var(--fill) var(--at),
			var(--loaded-track) var(--at) var(--loaded),
			var(--track) var(--loaded)
		);
	}
	input::-moz-range-thumb {
		width: var(--knob);
		height: var(--knob);
		border: 0;
		border-radius: var(--pill);
		background: var(--fill);
	}
	p {
		display: flex;
		justify-content: space-between;
		font-variant-numeric: tabular-nums;
	}
</style>
