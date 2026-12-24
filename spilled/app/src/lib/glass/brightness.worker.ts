import { CELLS, levelsOf, pictureAt } from './brightness.ts';

/**
 * Gets a frame of a video, or the address of a picture. Reading either back waits for the
 * graphics chip, which can take a second at the start.
 */
onmessage = async ({ data: [id, seen] }: MessageEvent<[number, ImageBitmap | string]>) => {
	const cells = typeof seen === 'string' ? await pictureAt(seen, CELLS).catch(() => undefined) : seen;
	postMessage([id, cells && levelsOf(cells)]);
};
