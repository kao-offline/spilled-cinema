import { GLASS, LOOK } from '../design/theme.ts';

/** How the glass values of `design/theme.ts` turn into what gets drawn. */

/** What a lens needs to draw one piece. In CSS pixels. */
export interface Optics {
	/** Width of the bent band along the edge. */
	bevel: number;
	/** How far the rim reaches inwards for its picture. */
	bend: number;
	/** How much further red is bent than blue, as a part of `bend`. */
	spread: number;
	saturation: number;
	brightness: number;
	/** Blur, in pixels. Just enough that text passing under the labels doesn't read. */
	frost: number;
}

/** The band is this part of the corner radius, so it shrinks along with a small piece. */
export const BAND = 0.62;

export function optics(radius: number, settings = GLASS): Optics {
	const bevel = Math.max(1, Math.min(radius * BAND, settings.depth));
	return {
		bevel,
		bend: bevel * (settings.refraction / 100) * 1.25,
		spread: settings.dispersion / 700,
		saturation: 1 + settings.dispersion / 400,
		brightness: LOOK.dimmed,
		frost: settings.frost / 2
	};
}

/** How much of `bend` applies at a depth into the band: 0 at the rim, 1 where it ends. */
export const curve = (depth: number) => (depth >= 1 ? 0 : (1 - Math.max(0, depth)) ** 2);

const lightOf = (level: number) => (level <= 0.04045 ? level / 12.92 : ((level + 0.055) / 1.055) ** 2.4);
/** The contrast of the glass's white text with an sRGB level. */
export const contrastOn = (level: number) => (lightOf(0.98) + 0.05) / (lightOf(level) + 0.05);

const TINT_LEVEL = LOOK.tint[1] / 255;
/** The brightest level that text can lie on. */
const READABLE = 1.055 * ((lightOf(0.98) + 0.05) / LOOK.contrast - 0.05) ** (1 / 2.4) - 0.055;

/**
 * How much dark the glass needs for white text to stay readable over a backdrop this
 * bright. `highlight` is how much white lies on the glass behind some of the text.
 */
export function tintFor(level: number, highlight = 0): number {
	const seen = level * LOOK.dimmed;
	const most = (READABLE - highlight) / (1 - highlight);
	if (seen <= most) return LOOK.clearest;
	return Math.max(LOOK.clearest, (seen - most) / (seen - TINT_LEVEL));
}
