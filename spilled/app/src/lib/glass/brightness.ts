export const GRID = 16;

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
let context: Context | null | undefined;

const canvas = () =>
	typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(GRID, GRID) : document.createElement('canvas');

/**
 * A picture the page already shows, so this comes from the browser's cache. Made from the
 * file and not from the element, because that would decode it on the page's own thread.
 */
export async function pictureAt(url: string, options: ImageBitmapOptions): Promise<ImageBitmap> {
	const file = await fetch(url, { cache: 'force-cache' });
	return createImageBitmap(await file.blob(), options);
}
export const CELLS = { resizeWidth: GRID, resizeHeight: GRID } satisfies ImageBitmapOptions;

/** The brightness of a picture that is already GRID cells wide and high, sRGB 0-1. */
export function levelsOf(cells: ImageBitmap): Float32Array | undefined {
	context ??= canvas().getContext('2d', { willReadFrequently: true }) as Context | null;
	if (!context) return;
	context.drawImage(cells, 0, 0);
	cells.close();
	const { data } = context.getImageData(0, 0, GRID, GRID);
	return Float32Array.from({ length: GRID * GRID }, (_, n) => {
		const [r = 0, g = 0, b = 0] = data.subarray(n * 4, n * 4 + 3);
		return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
	});
}
