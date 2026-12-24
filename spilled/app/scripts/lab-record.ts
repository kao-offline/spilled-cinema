import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LAB, MOTIONS, SIZES, serveLab, type Size } from './lab-shared.ts';

/**
 * Films the lab's motions: `node scripts/lab-record.ts <folder> [level] [engine] [phone|desktop]`.
 *
 * Time in the page stands still between pictures, so each film is an exact 60 frames a
 * second whatever this machine does. It shows how things move, not how fast they run:
 * `lab-measure.ts` tells that.
 */
const [folder = 'lab/media/films', level = 'full', engine = 'filter', only] = process.argv.slice(2);
const FRAME = 1000 / 60;
const server = await serveLab();
const browser = await chromium.launch({ channel: 'chrome' });
mkdirSync(folder, { recursive: true });
try {
	for (const size of (Object.keys(SIZES) as Size[]).filter((name) => !only || name === only)) {
		// Phone films are scaled down anyway.
		const scale = size === 'phone' ? 2 : 1;
		const context = await browser.newContext({ ...SIZES[size], deviceScaleFactor: scale });
		const page = await context.newPage();
		await page.clock.install();
		await page.goto(LAB);
		await page.waitForSelector('.lab');
		await page.selectOption('[aria-label=Level]', level);
		if (level === 'full') await page.selectOption('[aria-label=Engine]', engine);
		await page.evaluate(async () => {
			const video = document.querySelector('video');
			video?.pause();
			await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
		});
		await page.clock.runFor(3000);
		await page.waitForTimeout(800);
		// From here on time only passes in `wait`.
		await page.clock.pauseAt(new Date(Date.now() + 60_000));
		await page.clock.runFor(1000);
		const frames = resolve(folder, `frames-${size}`);
		rmSync(frames, { recursive: true, force: true });
		mkdirSync(frames);
		let count = 0;
		let time = 0;
		const wait = async (milliseconds: number) => {
			for (let left = milliseconds; left > FRAME / 2; left -= FRAME) {
				time += FRAME;
				await page.clock.runFor(Math.round(time) - Math.round(time - FRAME));
				await page.evaluate(async (seconds) => {
					const video = document.querySelector('video');
					const box = video?.getBoundingClientRect();
					if (!video || !box || box.bottom < 0 || box.top > innerHeight) return;
					await new Promise((done) => {
						video.addEventListener('seeked', done, { once: true });
						video.currentTime = seconds % video.duration;
					});
				}, time / 1000);
				await page.screenshot({
					path: join(frames, `${String(++count).padStart(5, '0')}.jpg`),
					type: 'jpeg',
					quality: 92
				});
			}
		};
		const scroll = async (to: number, milliseconds: number) => {
			const from = await page.evaluate(() => scrollY);
			const steps = Math.round(milliseconds / FRAME);
			for (let n = 1; n <= steps; n++) {
				const part = n / steps;
				const eased = part < 0.5 ? 2 * part * part : 1 - 2 * (1 - part) ** 2;
				await page.evaluate((top) => scrollTo(0, top), from + (to - from) * eased);
				await wait(FRAME);
			}
		};
		for (const [name, play] of Object.entries(MOTIONS)) {
			await wait(250);
			await play({ page, wait, scroll });
			await page.evaluate(() => scrollTo(0, 0));
			await page.clock.runFor(1500);
			console.log(size, name, count);
		}
		const film = join(folder, `glass-${size}-${level}${level === 'full' ? `-${engine}` : ''}.mp4`);
		execFileSync('ffmpeg', [
			...['-v', 'error', '-y', '-framerate', '60', '-i', join(frames, '%05d.jpg')],
			...['-c:v', 'libx264', '-crf', '19', '-preset', 'slow', '-pix_fmt', 'yuv420p'],
			...['-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-movflags', '+faststart', film]
		]);
		rmSync(frames, { recursive: true });
		console.log(film);
		await context.close();
	}
} finally {
	await browser.close();
	server.kill();
}
