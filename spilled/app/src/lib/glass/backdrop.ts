import type { Attachment } from 'svelte/attachments';
import { GRID, levelsOf } from './brightness.ts';
import { isStill } from './spring.ts';

export type Media = HTMLImageElement | HTMLVideoElement;

/** A picture or video that glass may float over, or a plain dark sheet that hides others. */
export interface Backdrop {
	media: Media | HTMLElement;
	/** Of the pieces under a glass, only those of the highest layer show. */
	layer: number;
	/** The dark drawn over it for its text. Glass has to know, as it sees both together. */
	shade?: Shade;
	/** Brightness of each cell, sRGB 0-1. */
	grid?: Float32Array;
}

/** How dark the picture gets, from 0 to 1, at each height from its top (0) to its bottom (1). */
export type Shade = readonly (readonly [at: number, dark: number])[];
/** The shader has room for this many. */
export const MAX_STOPS = 4;

export const shadeStyle = (shade: Shade) =>
	`linear-gradient(${shade.map(([at, dark]) => `rgb(7 8 12 / ${dark}) ${at * 100}%`).join(', ')})`;

function darkAt(shade: Shade | undefined, height: number): number {
	let [before, dark] = shade?.[0] ?? [0, 0];
	for (const [at, next] of shade ?? []) {
		if (height <= at) return at > before ? dark + ((next - dark) * (height - before)) / (at - before) : next;
		[before, dark] = [at, next];
	}
	return dark;
}

/** In page order, so later ones cover earlier ones. */
const backdrops = new Set<Backdrop>();

type Edges = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;
const openings = new Map<number, Edges>();

/** While a layer is still growing over the page, only what is inside `edges` shows. */
export function openLayer(layer: number, edges?: Edges) {
	if (edges) openings.set(layer, edges);
	else openings.delete(layer);
}

/** Whether a layer has reached the middle of this box. */
export function shows(layer: number, box: DOMRect): boolean {
	const edges = openings.get(layer);
	if (!edges) return true;
	const x = box.left + box.width / 2;
	const y = box.top + box.height / 2;
	return x > edges.left && x < edges.right && y > edges.top && y < edges.bottom;
}

/** Lets glass know what is under it: how bright it is, and the picture itself for the shader. */
export function backdrop(layer = 0, shade?: Shade): Attachment<HTMLElement> {
	return (media) => {
		const entry: Backdrop = { media, layer, shade };
		backdrops.add(entry);
		if (!isMedia(media)) return () => backdrops.delete(entry);
		const video = media instanceof HTMLVideoElement;
		const measure = async () => {
			const seen = await read(media);
			if (!seen) return;
			// The next cut may be to something bright, so over video glass stays on the dark side.
			entry.grid = video ? seen.map((level, n) => Math.max(level, 0.7, (entry.grid?.[n] ?? 0) * 0.85)) : seen;
		};
		const event = video ? 'loadeddata' : 'load';
		media.addEventListener(event, measure);
		if (isReady(media)) void measure();
		// The graphics chip has enough to do while something moves.
		const timer = video
			? setInterval(() => !media.paused && !document.hidden && isStill() && void measure(), 400)
			: undefined;
		return () => {
			backdrops.delete(entry);
			media.removeEventListener(event, measure);
			clearInterval(timer);
		};
	};
}

export const isMedia = (element: Element): element is Media =>
	element instanceof HTMLImageElement || element instanceof HTMLVideoElement;

export const isReady = (media: Media) =>
	media instanceof HTMLVideoElement ? media.readyState >= 2 : media.complete && media.naturalWidth > 0;

export const mediaSize = (media: Media): [number, number] =>
	media instanceof HTMLVideoElement
		? [media.videoWidth, media.videoHeight]
		: [media.naturalWidth, media.naturalHeight];

let worker: Worker | undefined;
let asked = 0;
const answers = new Map<number, (levels: Float32Array | undefined) => void>();

async function read(media: Media): Promise<Float32Array | undefined> {
	try {
		const cells = await createImageBitmap(media, { resizeWidth: GRID, resizeHeight: GRID });
		if (typeof OffscreenCanvas !== 'function') return levelsOf(cells);
		if (!worker) {
			worker = new Worker(new URL('./brightness.worker.ts', import.meta.url), { type: 'module' });
			worker.onmessage = ({ data: [id, levels] }: MessageEvent<[number, Float32Array | undefined]>) => {
				answers.get(id)?.(levels);
				answers.delete(id);
			};
		}
		const id = ++asked;
		worker.postMessage([id, cells], [cells]);
		return await new Promise((done) => answers.set(id, done));
	} catch {
		// Its host doesn't let us look.
		return;
	}
}

/** What shows of a picture that fills its box (`object-fit: cover`), as offset and size. */
export function covered([width, height]: [number, number], box: { width: number; height: number }) {
	const scale = Math.max(box.width / width, box.height / height);
	const w = box.width / (width * scale);
	const h = box.height / (height * scale);
	return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

const PAGE = 0.05;
/** A picture nobody could look at might be white. */
const UNKNOWN = 0.75;

interface Placed extends Backdrop {
	box: DOMRect;
}

/** How bright it is under a box, leaning towards the bright spots, sRGB 0-1. */
function brightnessUnder(box: DOMRect, placed: Placed[]): number {
	const under = placed.filter(
		({ box: b, layer }) =>
			b.left < box.right && b.right > box.left && b.top < box.bottom && b.bottom > box.top && shows(layer, box)
	);
	const top = Math.max(...under.map(({ layer }) => layer));
	const levels: number[] = [];
	for (let row = 0; row < 4; row++) {
		for (let column = 0; column < 10; column++) {
			const x = box.left + ((column + 0.5) / 10) * box.width;
			const y = box.top + ((row + 0.5) / 4) * box.height;
			let level = PAGE;
			for (const { media, layer, shade, grid, box: b } of under) {
				if (!isMedia(media) || layer < top || x < b.left || x > b.right || y < b.top || y > b.bottom) continue;
				if (!grid) {
					level = UNKNOWN;
					continue;
				}
				const part = covered(mediaSize(media), b);
				const u = part.x + ((x - b.left) / b.width) * part.w;
				const v = part.y + ((y - b.top) / b.height) * part.h;
				const cell = (n: number) => Math.min(GRID - 1, Math.max(0, Math.floor(n * GRID)));
				const dark = darkAt(shade, (y - b.top) / b.height);
				level = (grid[cell(v) * GRID + cell(u)] ?? UNKNOWN) * (1 - dark) + PAGE * dark;
			}
			levels.push(level);
		}
	}
	levels.sort((a, b) => a - b);
	return levels[Math.floor(levels.length * 0.9)] ?? PAGE;
}

const lookers = new Map<HTMLElement, (level: number) => void>();
let timer: ReturnType<typeof setInterval> | undefined;

/** Tells a piece of glass how bright it is under it, now and whenever that changes. */
export function watchBrightness(element: HTMLElement, tell: (level: number) => void): () => void {
	lookers.set(element, tell);
	look([element]);
	timer ??= setInterval(() => look(lookers.keys()), 120);
	return () => {
		lookers.delete(element);
		if (lookers.size) return;
		clearInterval(timer);
		timer = undefined;
	};
}

const onScreen = (box: DOMRect) =>
	box.width > 0 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;

/** Where every visible picture is. Read once for all pieces. */
export function placedBackdrops(): Placed[] {
	const placed: Placed[] = [];
	for (const entry of backdrops) {
		const box = entry.media.getBoundingClientRect();
		if (onScreen(box)) placed.push({ ...entry, box });
	}
	return placed;
}

function look(elements: Iterable<HTMLElement>) {
	if (document.hidden) return;
	const placed = placedBackdrops();
	for (const element of elements) {
		const box = element.getBoundingClientRect();
		if (onScreen(box)) lookers.get(element)?.(brightnessUnder(box, placed));
	}
}
