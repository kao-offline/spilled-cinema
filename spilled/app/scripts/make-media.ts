/** Makes the small media files the fixtures serve. Needs ffmpeg; the results are committed. */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../fixtures/media/', import.meta.url));
mkdirSync(out, { recursive: true });
const ffmpeg = (...args: string[]) =>
	execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { cwd: out, stdio: 'inherit' });

const X264 = ['-c:v', 'libx264', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-crf', '34'];
const AAC = ['-c:a', 'aac', '-ac', '1', '-ar', '44100', '-b:a', '24k'];

// One four-second segment per language, told apart by tone. The playlists repeat it, so
// a two-minute stream costs little.
for (const [lang, tone] of [
	['cs', 440],
	['en', 660]
] as const) {
	ffmpeg(
		...['-f', 'lavfi', '-i', 'testsrc=s=320x180:r=25:d=4'],
		...['-f', 'lavfi', '-i', `sine=f=${tone}:r=44100:d=4`],
		...[...X264, '-g', '100', '-bf', '0', ...AAC, '-shortest'],
		...['-muxdelay', '0', '-f', 'mpegts', '-mpegts_m2ts_mode', '0', `${lang}.m2ts`]
	);
}
ffmpeg(
	...['-f', 'lavfi', '-i', 'color=0x206030:s=320x180:r=25:d=60'],
	...['-f', 'lavfi', '-i', 'sine=f=550:r=44100:d=60'],
	...[...X264, '-g', '250', ...AAC, '-shortest', '-movflags', '+faststart', 'file.mp4']
);

// Artwork in TMDB's sizes. The backend pads them to the weight real ones have.
for (const width of [185, 342, 500, 780]) art('poster', width, Math.round(width * 1.5));
for (const width of [300, 780, 1280]) art('wide', width, Math.round((width * 9) / 16));

function art(name: string, width: number, height: number) {
	const source = `gradients=s=${width}x${height}:c0=0x1b2a49:c1=0xb5654a:x0=0:y0=0:x1=${width}:y1=${height}:d=1`;
	ffmpeg('-f', 'lavfi', '-i', source, '-frames:v', '1', '-q:v', '12', `${name}-${width}.jpg`);
}
