import {
	COLORS,
	DESKTOP_FROM,
	FOCUS,
	FONT,
	GLASS,
	LENGTHS,
	LOOK,
	MOVES,
	OTHER,
	RADII,
	SHADES,
	SHADOWS,
	SIDE_SHADE,
	TIMES,
	TYPE,
	type Shade,
	type Sized,
	type TypeStyle
} from './theme.ts';

/** Turns `theme.ts` into CSS variables. `vite.config.ts` puts the result into `theme.css`. */
type Theme = {
	COLORS: Record<string, string>;
	DESKTOP_FROM: number;
	FOCUS: Record<string, Sized<number>>;
	FONT: string;
	GLASS: typeof GLASS;
	LENGTHS: Record<string, Sized<number | string>>;
	LOOK: typeof LOOK;
	MOVES: Record<string, number>;
	OTHER: Record<string, Sized<number | string>>;
	RADII: Record<string, Sized<number>>;
	SHADES: Record<string, readonly [Shade, Shade, Shade]>;
	SHADOWS: Record<string, string>;
	SIDE_SHADE: Shade;
	TIMES: Record<string, string>;
	TYPE: Record<string, TypeStyle>;
};

const PHONE = 0;
const DESKTOP = 1;
const TV = 2;

const at = <T>(value: Sized<T>, size: number): T => (Array.isArray(value) ? value[size] : value) as T;

const length = (value: number | string, size: number) =>
	typeof value === 'string' ? value : value === 0 ? '0px' : size === TV ? `calc(${value} * var(--unit))` : `${value}px`;

/** `rgb(13 16 22 / 0.5)` out of `#0d1016`. */
const faded = (color: string, dark: number) => {
	const parts = [1, 3, 5].map((n) => parseInt(color.slice(n, n + 2), 16));
	return `rgb(${parts.join(' ')} / ${dark})`;
};
export const gradient = (shade: Shade, color: string, to = 'bottom') =>
	`linear-gradient(to ${to}, ${shade.map(([place, dark]) => `${faded(color, dark)} ${+(place * 100).toFixed(1)}%`).join(', ')})`;

export function themeVariables(theme: Theme, size: number): Record<string, string> {
	const all: Record<string, string> = {};
	const put = (name: string, value: string | number) => {
		if (name in all) throw new Error(`Two values in theme.ts are called ${name}.`);
		all[name] = String(value);
	};
	for (const [name, value] of Object.entries(theme.COLORS)) put(name, value);
	put('font', theme.FONT);
	for (const [name, { size: s, line, weight }] of Object.entries(theme.TYPE)) {
		put(`type-${name}`, `${at(weight, size)} ${length(at(s, size), size)}/${length(at(line, size), size)} ${theme.FONT}`);
		// To make room for text that isn't there yet.
		put(`line-${name}`, length(at(line, size), size));
	}
	for (const group of [theme.LENGTHS, theme.RADII, theme.FOCUS]) {
		for (const [name, value] of Object.entries(group)) put(name, length(at(value, size), size));
	}
	for (const [name, value] of Object.entries(theme.OTHER)) put(name, at(value, size));
	for (const [name, value] of Object.entries(theme.SHADOWS)) put(name, value);
	for (const [name, value] of Object.entries(theme.TIMES)) put(`time-${name}`, value);
	for (const [name, value] of Object.entries(theme.MOVES)) put(name, `${value}px`);
	for (const [name, value] of Object.entries(theme.SHADES)) {
		const down = gradient(value[size]!, theme.COLORS.page!);
		const side = name === 'home' && size !== PHONE;
		put(`shade-${name}`, side ? `${gradient(theme.SIDE_SHADE, theme.COLORS.page!, 'right')}, ${down}` : down);
	}
	return all;
}

/** What `Glass.svelte` draws with. The same on every screen. */
function glassVariables({ GLASS, LOOK }: Theme): Record<string, string> {
	const angle = `${GLASS.angle + 180}deg`;
	const white = (dark: number) => `rgb(255 255 255 / ${dark})`;
	const [lit, edge, far] = LOOK.rim;
	const [cool, warm] = LOOK.fringeColors;
	return {
		'glass-light': '255 255 255',
		'glass-dark': LOOK.tint.join(' '),
		'glass-flat': String(LOOK.flat),
		'glass-solid': `rgb(${LOOK.solid.join(' ')})`,
		'glass-highlight': white(LOOK.highlight),
		'glass-glow': String(LOOK.glow),
		'glass-glow-size': `${LOOK.glowSize}px`,
		'glass-edge': `${LOOK.edge}px`,
		'glass-rim': `linear-gradient(${angle}, ${white(lit)}, ${white(edge)} 28%, ${white(edge)} 62%, ${white(far)})`,
		'glass-sheen': `linear-gradient(${angle}, ${white(LOOK.sheen)}, transparent 45%)`,
		'glass-inside': [
			`inset 1.5px 1.5px 2px rgb(${cool} / ${LOOK.fringe})`,
			`inset -1.5px -1.5px 2px rgb(${warm} / ${LOOK.fringe})`,
			`inset 0 0 12px ${white(LOOK.sheen)}`
		].join(', ')
	};
}

const block = (values: Record<string, string>, except: Record<string, string> = {}) =>
	Object.entries(values)
		.filter(([name, value]) => except[name] !== value)
		.map(([name, value]) => `--${name}:${value};`)
		.join('');

export function themeCss(theme: Theme): string {
	const [phone, desktop, tv] = [PHONE, DESKTOP, TV].map((size) => themeVariables(theme, size));
	const classes = Object.entries(theme.TYPE)
		.map(([name, { tracking = 0 }]) => `.type-${name}{font:var(--type-${name});letter-spacing:${tracking}em}`)
		.join('\n');
	return [
		`:root{${block({ ...phone!, ...glassVariables(theme) })}}`,
		`@media (min-width:${theme.DESKTOP_FROM}px){:root{${block(desktop!, phone)}}}`,
		// Written after both, and stronger, so a TV of any width is a TV.
		`:root[data-size='tv']{--unit:calc(100vw / 1920);${block(tv!)}}`,
		classes
	].join('\n');
}

export const css = () =>
	themeCss({
		COLORS,
		DESKTOP_FROM,
		FOCUS,
		FONT,
		GLASS,
		LENGTHS,
		LOOK,
		MOVES,
		OTHER,
		RADII,
		SHADES,
		SHADOWS,
		SIDE_SHADE,
		TIMES,
		TYPE
	});
