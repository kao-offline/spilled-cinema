import { isTvBrowser } from '../design/size.ts';
import { FrameJudge, LEVELS, type Level } from './frames.ts';
import { watchFrames } from './spring.ts';

/** `filter` bends the live page and works in Chromium. `shader` bends pictures and video. */
export type Engine = 'filter' | 'shader';

const KEY = 'spilled-glass';
/** A device that was once too slow gets another chance: it may just have been busy. */
const REMEMBER = 7 * 24 * 60 * 60 * 1000;

/** Other browsers accept the CSS and then draw nothing, so asking CSS.supports is no use. */
const chromium = () => 'chrome' in globalThis || /\bChrom(e|ium)\//.test(navigator.userAgent);

function shaders() {
	const context = document.createElement('canvas').getContext('webgl2', {
		failIfMajorPerformanceCaveat: true
	});
	context?.getExtension('WEBGL_lose_context')?.loseContext();
	return Boolean(context);
}

/** A Raspberry Pi or another small Linux board. Android says so in its name. */
const smallBoard = () =>
	/Linux (aarch64|armv)/.test(`${navigator.platform} ${navigator.userAgent}`) &&
	!/Android/.test(navigator.userAgent);

class Quality {
	/** Everyone starts here: it needs no script. */
	level = $state<Level>('simple');
	engine = $state<Engine>('filter');
	forced = $state<Level>();
	private judge: FrameJudge | undefined;
	private best: Level = 'simple';

	/** Call once the page has painted. */
	start(): () => void {
		const canFilter = chromium();
		const canBend = canFilter || shaders();
		this.engine = canFilter ? 'filter' : 'shader';
		this.best = smallBoard() ? 'solid' : canBend && !isTvBrowser(navigator.userAgent) ? 'full' : 'simple';
		this.judge = new FrameJudge(this.worse(this.best, this.remembered()));
		const clear = matchMedia('(prefers-reduced-transparency: reduce)');
		const pick = () => {
			this.level = this.forced ?? (clear.matches ? 'solid' : (this.judge?.level ?? this.best));
		};
		pick();
		clear.addEventListener('change', pick);
		const stop = watchFrames((gap) => {
			if (this.forced || clear.matches) return;
			const level = this.judge?.frame(gap);
			if (!level) return;
			this.level = level;
			localStorage.setItem(KEY, JSON.stringify({ level, at: Date.now() }));
		});
		return () => {
			stop();
			clear.removeEventListener('change', pick);
		};
	}

	/** Without a level it is chosen again, from the best this device can do. */
	force(level?: Level) {
		this.forced = level;
		if (!level) {
			localStorage.removeItem(KEY);
			this.judge = new FrameJudge(this.best);
		}
		this.level = level ?? this.best;
	}

	private worse(a: Level, b: Level) {
		return LEVELS.indexOf(a) > LEVELS.indexOf(b) ? a : b;
	}

	private remembered(): Level {
		try {
			const { level, at } = JSON.parse(localStorage.getItem(KEY) ?? '');
			if (LEVELS.includes(level) && Date.now() - at < REMEMBER) return level;
		} catch {
			// Nothing kept, or not ours.
		}
		return 'full';
	}
}

export const quality = new Quality();
