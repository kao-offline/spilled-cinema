import { levelsOf } from './brightness.ts';

/** Reading a picture back waits for the graphics chip, which can take a second at the start. */
onmessage = ({ data: [id, cells] }: MessageEvent<[number, ImageBitmap]>) => {
	postMessage([id, levelsOf(cells)]);
};
