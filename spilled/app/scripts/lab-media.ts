import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

/**
 * Gets pictures and a clip for the glass lab from two open films, into `lab/media`, which
 * git ignores. Needs `ffmpeg`. Sintel and Big Buck Bunny are (c) Blender Foundation,
 * CC BY 3.0.
 */
const folder = new URL('../lab/media/', import.meta.url);
mkdirSync(folder, { recursive: true });

async function get(name: string, url: string) {
	if (existsSync(new URL(name, folder))) return;
	const answer = await fetch(url);
	if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
	writeFileSync(new URL(name, folder), Buffer.from(await answer.arrayBuffer()));
}
await get('sintel.mp4', 'https://download.blender.org/durian/trailer/sintel_trailer-1080p.mp4');
await get('bunny.mov', 'https://download.blender.org/peach/trailer/trailer_1080p.mov');

const ffmpeg = (...args: string[]) =>
	execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { cwd: folder, stdio: 'inherit' });

/** Sintel has black bars. */
const PICTURE = { 'sintel.mp4': 'crop=1920:816:0:132,', 'bunny.mov': '' };
type Film = keyof typeof PICTURE;

const HEROES: [Film, number][] = [
	['sintel.mp4', 29.3],
	['bunny.mov', 11],
	['sintel.mp4', 22.5],
	['sintel.mp4', 37]
];
HEROES.forEach(([film, at], n) => {
	const filter = `${PICTURE[film]}scale=-2:900`;
	ffmpeg('-ss', `${at}`, '-i', film, '-vf', filter, '-frames:v', '1', '-q:v', '3', `hero-${n + 1}.jpg`);
});

/** Film, second, and the middle of the crop as a part of the width. */
const POSTERS: [Film, number, number][] = [
	['sintel.mp4', 29.3, 0.15],
	['bunny.mov', 11, 0.5],
	['sintel.mp4', 13, 0.5],
	['sintel.mp4', 31, 0.05],
	['bunny.mov', 25.6, 0.72],
	['sintel.mp4', 7, 0.36],
	['sintel.mp4', 22.5, 0.35],
	['bunny.mov', 5, 0.5],
	['sintel.mp4', 15, 0.42],
	['sintel.mp4', 38, 0.3],
	['bunny.mov', 25.6, 0.28],
	['sintel.mp4', 33, 0.6]
];
POSTERS.forEach(([film, at, middle], n) => {
	const filter = `${PICTURE[film]}crop=ih*2/3:ih:(iw-ih*2/3)*${middle}:0,scale=400:600`;
	ffmpeg('-ss', `${at}`, '-i', film, '-vf', filter, '-frames:v', '1', '-q:v', '4', `poster-${n + 1}.jpg`);
});

ffmpeg(
	...['-ss', '24.2', '-t', '11', '-i', 'sintel.mp4', '-an'],
	...['-vf', `${PICTURE['sintel.mp4']}scale=1280:-2`],
	...['-c:v', 'libx264', '-crf', '23', '-g', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'clip.mp4']
);
