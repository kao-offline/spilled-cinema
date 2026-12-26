import type { Lens } from './lens.ts';
import { BAND, curve, optics } from './material.ts';

/**
 * Bends the live page with an SVG filter as `backdrop-filter`. Only Chromium draws it.
 *
 * The filter moves each pixel by what a map says: red for sideways, green for up and down.
 * The map is cut in nine like a resizable frame, so a piece can change size every frame
 * without drawing a new map.
 */
const CELL = 64;
const NEUTRAL = 128;
const SVG = 'http://www.w3.org/2000/svg';
type Vector = [x: number, y: number];

function slice(width: number, height: number, at: (u: number, v: number) => Vector): string {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext('2d', { willReadFrequently: true })!;
	const image = context.createImageData(width, height);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const [right, down] = at((x + 0.5) / width, (y + 0.5) / height);
			image.data.set([NEUTRAL + 127 * right, NEUTRAL + 127 * down, NEUTRAL, 255], (y * width + x) * 4);
		}
	}
	context.putImageData(image, 0, 0);
	return canvas.toDataURL();
}

function corner(u: number, v: number): Vector {
	const x = 1 - u;
	const y = 1 - v;
	const out = Math.hypot(x, y) || 1;
	const pull = curve((1 - out) / BAND);
	return [(x / out) * pull, (y / out) * pull];
}

const edge = (depth: number) => curve(depth / BAND);

/** Each write makes the browser build the filter again, so only real changes. */
function set(element: Element, name: string, value: number) {
	const text = value.toFixed(2);
	if (element.getAttribute(name) !== text) element.setAttribute(name, text);
}

let slices: Record<string, string> | undefined;
const mapSlices = () =>
	(slices ??= {
		top: slice(1, CELL, (_, v) => [0, edge(v)]),
		bottom: slice(1, CELL, (_, v) => [0, -edge(1 - v)]),
		left: slice(CELL, 1, (u) => [edge(u), 0]),
		right: slice(CELL, 1, (u) => [-edge(1 - u), 0]),
		topLeft: slice(CELL, CELL, corner),
		topRight: slice(CELL, CELL, (u, v) => flip(corner(1 - u, v), -1, 1)),
		bottomLeft: slice(CELL, CELL, (u, v) => flip(corner(u, 1 - v), 1, -1)),
		bottomRight: slice(CELL, CELL, (u, v) => flip(corner(1 - u, 1 - v), -1, -1))
	});
const flip = ([x, y]: Vector, right: number, down: number): Vector => [x * right, y * down];

let decoded: Promise<unknown> | undefined;
let count = 0;

function element(name: string, attributes: Record<string, string | number>, ...children: Element[]) {
	const made = document.createElementNS(SVG, name);
	for (const [key, value] of Object.entries(attributes)) made.setAttribute(key, String(value));
	made.append(...children);
	return made;
}

/** Red bends furthest and blue least, which gives the rim its faint colours. */
const CHANNELS = [
	{ name: 'red', side: 1, keep: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0' },
	{ name: 'green', side: 0, keep: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0' },
	{ name: 'blue', side: -1, keep: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0' }
];

export async function filterLens(): Promise<Lens> {
	const sources = mapSlices();
	const names = Object.keys(sources);
	const pieces = new Map(
		names.map((name) => [
			name,
			element('feImage', { href: sources[name]!, preserveAspectRatio: 'none', result: name })
		])
	);
	const bends = CHANNELS.map(({ name }) =>
		element('feDisplacementMap', {
			in: 'SourceGraphic',
			in2: 'map',
			xChannelSelector: 'R',
			yChannelSelector: 'G',
			result: `${name}-bent`
		})
	);
	const id = `glass-${++count}`;
	const filter = element(
		'filter',
		{
			id,
			x: 0,
			y: 0,
			filterUnits: 'userSpaceOnUse',
			primitiveUnits: 'userSpaceOnUse',
			'color-interpolation-filters': 'sRGB'
		},
		element('feFlood', { 'flood-color': `rgb(${NEUTRAL} ${NEUTRAL} ${NEUTRAL})`, result: 'flat' }),
		...pieces.values(),
		element(
			'feMerge',
			{ result: 'map' },
			...['flat', ...names].map((name) => element('feMergeNode', { in: name }))
		),
		...CHANNELS.flatMap(({ name, keep }, n) => [
			bends[n]!,
			element('feColorMatrix', { in: `${name}-bent`, values: keep, result: name })
		]),
		element('feBlend', { in: 'red', in2: 'green', mode: 'screen', result: 'two' }),
		element('feBlend', { in: 'two', in2: 'blue', mode: 'screen' })
	);
	const holder = element('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' }, filter);
	document.body.append(holder);
	// Decoded before the filter shows, or the first frames would be unbent.
	await (decoded ??= Promise.all(
		names.map((name) => Object.assign(new Image(), { src: sources[name] }).decode().catch(() => undefined))
	));

	return {
		filter: `url(#${id})`,
		resize(width, height, radius) {
			const middle = Math.max(0, width - 2 * radius);
			const side = Math.max(0, height - 2 * radius);
			const right = width - radius;
			const bottom = height - radius;
			const place = (name: string, x: number, y: number, w: number, h: number) => {
				const piece = pieces.get(name)!;
				set(piece, 'x', x);
				set(piece, 'y', y);
				set(piece, 'width', Math.max(w, 0.01));
				set(piece, 'height', Math.max(h, 0.01));
			};
			set(filter, 'width', width);
			set(filter, 'height', height);
			place('topLeft', 0, 0, radius, radius);
			place('topRight', right, 0, radius, radius);
			place('bottomLeft', 0, bottom, radius, radius);
			place('bottomRight', right, bottom, radius, radius);
			// These reach a little under the corners, or a seam would show between them.
			place('top', radius - 1, 0, middle + 2, radius);
			place('bottom', radius - 1, bottom, middle + 2, radius);
			place('left', 0, radius - 1, radius, side + 2);
			place('right', right, radius - 1, radius, side + 2);
			const { bend, spread } = optics(radius);
			CHANNELS.forEach(({ side }, n) =>
				set(bends[n]!, 'scale', 2 * bend * (1 + side * spread))
			);
		},
		destroy() {
			holder.remove();
		}
	};
}
