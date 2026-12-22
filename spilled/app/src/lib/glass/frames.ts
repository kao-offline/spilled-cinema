export type Level = 'full' | 'simple' | 'solid';
export const LEVELS: readonly Level[] = ['full', 'simple', 'solid'];

/** Frames per verdict. */
const WINDOW = 60;
/** 60 frames a second with half a frame to spare. A 120 Hz screen isn't asked for more. */
const LATE = 25;
/** Longer gaps are a hidden tab or a page still loading. */
const PAUSE = 250;
const TOO_MANY = 0.2;

/**
 * Decides when glass has to get cheaper. Only frames in which something moved count. If a
 * cheaper level doesn't help, glass wasn't the problem and the better one comes back.
 */
export class FrameJudge {
	level: Level;
	private frames = 0;
	private late = 0;
	private before: { level: Level; rate: number } | undefined;
	private settled = false;

	constructor(level: Level) {
		this.level = level;
	}

	/** Returns the new level when it changes. */
	frame(milliseconds: number): Level | undefined {
		if (this.settled || milliseconds > PAUSE) return;
		this.frames++;
		if (milliseconds > LATE) this.late++;
		if (this.frames < WINDOW) return;
		const rate = this.late / this.frames;
		this.frames = this.late = 0;
		const { before } = this;
		this.before = undefined;
		if (before && rate > TOO_MANY && rate > before.rate * 0.7) {
			this.settled = true;
			return (this.level = before.level);
		}
		const cheaper = LEVELS[LEVELS.indexOf(this.level) + 1];
		if (rate <= TOO_MANY || !cheaper) return;
		this.before = { level: this.level, rate };
		return (this.level = cheaper);
	}
}
