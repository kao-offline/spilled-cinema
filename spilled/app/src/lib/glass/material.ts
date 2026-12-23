/**
 * Everything that decides how glass looks is in this file: change it here when a design is
 * approved. The rest of the folder only draws it.
 *
 * The user wants it cleaner, dimmer and easier to read, and not clearer. So the dark in it
 * never goes away, what lies behind is dimmed, and its colours and shine are faint.
 */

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
	dispersion: 25,
	frost: 4,
	splay: 0
};

export const LOOK = {
	/** The dark that is mixed into the glass, sRGB 0-255. */
	tint: [14, 14, 18],
	/** How much of it, at the least. More over bright pictures: see `tintFor`. */
	clearest: 0.42,
	/** Contrast of white text with what is behind it. The accessibility rules ask for 4.5, or 7 at best. */
	contrast: 7,
	/** What is left of the light behind the glass. */
	dimmed: 0.72,
	/** How white the selected place in a row is. */
	highlight: 0.15,
	/** The rim: where the light meets it, just past that, and where it leaves on the far side. */
	rim: [0.6, 0.14, 0.4],
	/** The faint colours beside the rim. */
	fringe: 0.08,
	/** Light on the side that faces the lamp. */
	sheen: 0.05,
	/** Under a finger. */
	glow: 0.32,
	/** The solid level has no picture behind it. */
	solid: [28, 30, 38]
} as const;

/** How dark a picture gets under text that lies on it without glass, from its top to its bottom. */
export const SHADES = {
	/** The wide picture at the top of a page. */
	banner: [
		[0.3, 0],
		[1, 0.85]
	],
	/** The wide picture that fills a title's page. */
	title: [
		[0, 0.2],
		[0.45, 0.5],
		[1, 0.94]
	],
	/** On a phone the poster is the top of the page, and runs out into its text. */
	poster: [
		[0.4, 0],
		[0.7, 0.7],
		[1, 1]
	]
} as const satisfies Record<string, readonly (readonly [at: number, dark: number])[]>;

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
