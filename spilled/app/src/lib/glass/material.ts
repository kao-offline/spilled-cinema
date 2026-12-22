/**
 * The seven numbers of Figma's Glass effect, as in the_race_team's `glass.ts`, so a value
 * means the same in a design and here.
 */
export interface GlassSettings {
	/** Where the light comes from, in degrees. */
	angle: number;
	refraction: number;
	depth: number;
	dispersion: number;
	frost: number;
	splay: number;
}

export const GLASS: GlassSettings = {
	angle: -45,
	refraction: 80,
	depth: 20,
	dispersion: 50,
	frost: 4,
	splay: 0
};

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
		brightness: 0.92,
		frost: settings.frost / 2
	};
}

/** How much of `bend` applies at a depth into the band: 0 at the rim, 1 where it ends. */
export const curve = (depth: number) => (depth >= 1 ? 0 : (1 - Math.max(0, depth)) ** 2);

/** The dark that is mixed into the glass, sRGB 0-255. */
export const TINT = [17, 15, 20] as const;
const TINT_LEVEL = 0.06;
/** White text on this sRGB level has a contrast of 4.5. */
const READABLE = 0.44;
const CLEAREST = 0.14;

/**
 * How much dark the glass needs for white text to stay readable over a backdrop this
 * bright. `highlight` is how much white lies on the glass behind some of the text.
 */
export function tintFor(level: number, highlight = 0): number {
	const seen = level * 0.92;
	const most = (READABLE - highlight) / (1 - highlight);
	if (seen <= most) return CLEAREST;
	return Math.max(CLEAREST, (seen - most) / (seen - TINT_LEVEL));
}
