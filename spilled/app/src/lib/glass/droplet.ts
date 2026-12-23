/**
 * The moving droplet of liquid-gooey 0.2.2, without React and for sideways movement only.
 * MIT, Copyright (c) 2026 Jakub. The licence is in `liquid-gooey.LICENSE`.
 */
import { SPRINGS } from '../design/theme.ts';
import { Spring } from './spring.ts';

export interface Blob {
	x: number;
	radius: number;
}
export interface DropletShape {
	/** The body: its middle, and a size that gets longer and thinner with speed. */
	x: number;
	width: number;
	height: number;
	/** What it drags behind: the tail and two drops between that and the body. */
	drops: Blob[];
}

const STRETCH = 0.0006;
const MAX_STRETCH = 0.32;
const TAIL = 0.62;
/** Pixels a second at which a tail starts to show, and how many more until it is whole. */
const ONSET = [20, 120] as const;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export class Droplet {
	private tail: Spring | undefined;

	/**
	 * Its middle, its speed in pixels a second, its size at rest, and the walls it
	 * stays between. Swinging past an end it is squashed against the wall instead.
	 */
	step(seconds: number, x: number, speed: number, width: number, height: number, walls: [number, number]) {
		const tail = (this.tail ??= new Spring(x, SPRINGS.tail));
		tail.target = x;
		const moving = tail.step(seconds, 0.05);
		const stretch = Math.min(MAX_STRETCH, Math.abs(speed) * STRETCH);
		const base = height / 2;
		const long = width * (1 + stretch);
		const reach = long / 2 + base * 0.9;
		const lag = clamp(tail.value - x, -reach, reach);
		const size = TAIL * clamp((Math.abs(speed) - ONSET[0]) / ONSET[1], 0, 1);
		const drop = (along: number, part: number): Blob => {
			const radius = base * part * size;
			return { x: clamp(x + lag * along, walls[0] + radius, walls[1] - radius), radius };
		};
		const left = clamp(x - long / 2, walls[0], walls[1]);
		const right = clamp(x + long / 2, walls[0], walls[1]);
		const shape: DropletShape = {
			x: (left + right) / 2,
			width: Math.max(base, right - left),
			height: height * (1 - stretch * 0.55),
			drops: size ? [drop(1, 0.8), drop(0.75, 1), drop(0.45, 1.3)] : []
		};
		return { moving, shape };
	}
}
