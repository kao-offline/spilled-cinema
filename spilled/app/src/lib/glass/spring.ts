/** Stiffness and damping, mass 1. */
export type SpringFeel = readonly [stiffness: number, damping: number];

/** The first three are liquid-gooey's presets. */
export const FEEL = {
	snappy: [480, 34],
	smooth: [190, 26],
	bouncy: [320, 17],
	/** For large things: settles without swinging past. */
	grow: [260, 28]
} as const satisfies Record<string, SpringFeel>;

export const reducedMotion = () =>
	typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A spring that can be sent somewhere else at any moment and keeps its speed. Solved
 * exactly, so it moves the same at any frame rate and a late frame can't make it explode.
 */
export class Spring {
	value: number;
	target: number;
	velocity = 0;
	feel: SpringFeel;

	constructor(value: number, feel: SpringFeel = FEEL.snappy) {
		this.value = this.target = value;
		this.feel = feel;
	}

	jump(value: number) {
		this.value = this.target = value;
		this.velocity = 0;
	}

	/** Returns whether it is still moving. `rest` is the distance that no longer shows. */
	step(seconds: number, rest = 0.001): boolean {
		const [stiffness, damping] = this.feel;
		const natural = Math.sqrt(stiffness);
		const ratio = damping / (2 * natural);
		const away = this.value - this.target;
		const speed = this.velocity;
		if (ratio < 1) {
			const decay = ratio * natural;
			const swing = natural * Math.sqrt(1 - ratio * ratio);
			const b = (speed + decay * away) / swing;
			const fade = Math.exp(-decay * seconds);
			const cos = Math.cos(swing * seconds);
			const sin = Math.sin(swing * seconds);
			this.value = this.target + fade * (away * cos + b * sin);
			this.velocity = fade * ((b * swing - decay * away) * cos - (away * swing + decay * b) * sin);
		} else {
			const b = speed + natural * away;
			const fade = Math.exp(-natural * seconds);
			this.value = this.target + fade * (away + b * seconds);
			this.velocity = fade * (speed - natural * b * seconds);
		}
		if (Math.abs(this.value - this.target) > rest || Math.abs(this.velocity) > rest * 10) return true;
		this.jump(this.target);
		return false;
	}
}

/** Return false when there is nothing left to do. */
export type Step = (seconds: number, now: number) => boolean;

const steps = new Set<Step>();
/** Steps that only follow something else, such as a playing video. */
const followers = new Set<Step>();
let waiting: (() => void)[] = [];
const watchers = new Set<(milliseconds: number) => void>();
let last = 0;
let running = false;

/** Adding a step that is already running does nothing, so callers needn't keep track. */
export function animate(step: Step, { follows = false } = {}): () => void {
	steps.add(step);
	if (follows) followers.add(step);
	if (!running) {
		running = true;
		last = 0;
		requestAnimationFrame(frame);
	}
	return () => steps.delete(step);
}

/** Whether nothing moves right now. */
export const isStill = () => steps.size === [...steps].filter((step) => followers.has(step)).length;

/** Waits until nothing moves, for work that would cost a frame. */
export const whenStill = () => new Promise<void>((done) => (isStill() ? done() : waiting.push(done)));

/** Called with the time between frames, only while something moves. */
export function watchFrames(watcher: (milliseconds: number) => void): () => void {
	watchers.add(watcher);
	return () => watchers.delete(watcher);
}

function frame(now: number) {
	const gap = last ? now - last : 0;
	last = now;
	if (gap) for (const watcher of watchers) watcher(gap);
	// The first frame already moves: a press must show in it.
	const seconds = Math.min(gap || 1000 / 60, 64) / 1000;
	for (const step of steps) if (!step(seconds, now)) steps.delete(step);
	if (waiting.length && isStill()) {
		for (const done of waiting) done();
		waiting = [];
	}
	running = steps.size > 0;
	if (running) requestAnimationFrame(frame);
}
