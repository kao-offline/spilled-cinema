import { chromium, type CDPSession, type Page } from '@playwright/test';
import { LAB, MOTIONS, SIZES, serveLab, type Size } from './lab-shared.ts';

/**
 * Plays the lab's motions live with the processor slowed down four times, and prints the
 * time between frames: `node scripts/lab-measure.ts [slowdown] [phone|desktop]`. The slowdown doesn't
 * reach the graphics chip, so a phone with a weak one can still do worse.
 */
const [slowdown = '4', only = ''] = process.argv.slice(2);
const LOOKS = [
	['full', 'filter'],
	['full', 'shader'],
	['simple', ''],
	['solid', '']
] as const;
/** Half a frame late at 60 a second. */
const LATE = 25;

const pick = (sorted: number[], part: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))] ?? 0;

async function busy(session: CDPSession): Promise<number> {
	const { metrics } = await session.send('Performance.getMetrics');
	return (metrics.find(({ name }) => name === 'TaskDuration')?.value ?? 0) * 1000;
}

/**
 * The lowest contrast of the glass text colour with what is behind it, over each label.
 * The labels are hidden for the picture.
 */
async function contrast(page: Page): Promise<number> {
	const boxes = await page.evaluate(() => {
		const found: number[][] = [];
		for (const content of document.querySelectorAll('.glass .content')) {
			const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
			while (walker.nextNode()) {
				const range = document.createRange();
				range.selectNodeContents(walker.currentNode);
				const { x, y, width, height } = range.getBoundingClientRect();
				const parent = walker.currentNode.parentElement;
				if (width < 4 || y < 0 || y + height > innerHeight || !parent) continue;
				if (parent.closest('[inert]') || Number(getComputedStyle(parent).opacity) < 0.9) continue;
				found.push([x, y, width, height]);
			}
		}
		return found;
	});
	const style = await page.addStyleTag({
		content: `.glass .content * { color: transparent !important }
			.glass .content svg:not(:has(filter)) { opacity: 0 }`
	});
	const picture = (await page.screenshot({ scale: 'css' })).toString('base64');
	await style.evaluate((element) => (element as Element).remove());
	return page.evaluate(
		async ([source, list]) => {
			const image = new Image();
			image.src = `data:image/png;base64,${source}`;
			await image.decode();
			const canvas = document.createElement('canvas');
			canvas.width = image.width;
			canvas.height = image.height;
			const context = canvas.getContext('2d')!;
			context.drawImage(image, 0, 0);
			const linear = (value: number) => (value /= 255) <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
			const light = (r = 0, g = 0, b = 0) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
			let worst = 21;
			for (const [x = 0, y = 0, width = 0, height = 0] of list as number[][]) {
				const { data } = context.getImageData(x, y, width, height);
				const levels: number[] = [];
				for (let n = 0; n < data.length; n += 4) levels.push(light(data[n], data[n + 1], data[n + 2]));
				levels.sort((a, b) => a - b);
				const brightest = levels[Math.floor(levels.length * 0.95)] ?? 0;
				worst = Math.min(worst, (light(248, 250, 252) + 0.05) / (brightest + 0.05));
			}
			return worst;
		},
		[picture, boxes] as const
	);
}

interface Counting {
	stopCounting(): number[];
}
const countFrames = (page: Page) =>
	page.evaluate(() => {
		const gaps: number[] = [];
		let last = 0;
		let on = true;
		const step = (now: number) => {
			if (last) gaps.push(now - last);
			last = now;
			if (on) requestAnimationFrame(step);
		};
		requestAnimationFrame(step);
		Object.assign(globalThis, { stopCounting: () => ((on = false), gaps) });
	});

console.log('Milliseconds between frames: median, 95%, 99%, worst; frames late; main thread work a frame');
const server = await serveLab();
const browser = await chromium.launch({ channel: 'chrome' });
try {
	for (const size of (Object.keys(SIZES) as Size[]).filter((name) => name.includes(only))) {
		for (const [level, engine] of LOOKS) {
			const context = await browser.newContext(SIZES[size]);
			const page = await context.newPage();
			const session = await context.newCDPSession(page);
			await session.send('Performance.enable');
			await page.goto(LAB);
			await page.waitForSelector('.lab');
			await page.selectOption('[aria-label=Level]', level);
			if (engine) await page.selectOption('[aria-label=Engine]', engine);
			await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
			const wait = (milliseconds: number) => page.waitForTimeout(milliseconds);
			await wait(1500);
			await session.send('Emulation.setCPUThrottlingRate', { rate: Number(slowdown) });
			const scroll = (to: number, milliseconds: number) =>
				page.evaluate(
					([top, length]) =>
						new Promise<void>((done) => {
							const from = scrollY;
							const start = performance.now();
							const step = (now: number) => {
								const part = Math.min(1, Math.max(0, (now - start) / length));
								scrollTo(0, from + (top - from) * part);
								if (part < 1) requestAnimationFrame(step);
								else done();
							};
							requestAnimationFrame(step);
						}),
					[to, milliseconds] as const
				);
			// The first time round the browser still builds its shaders and decodes pictures.
			for (const round of ['first', 'again']) {
				for (const [name, play] of Object.entries(MOTIONS)) {
					await countFrames(page);
					const before = await busy(session);
					await play({ page, wait, scroll });
					const work = (await busy(session)) - before;
					const gaps = await page.evaluate(() => (globalThis as unknown as Counting).stopCounting());
					gaps.sort((a, b) => a - b);
					const late = gaps.filter((gap) => gap > LATE).length;
					console.log(
						[
							...[size.padEnd(7), `${level} ${engine}`.padEnd(11), round, name.padEnd(8)],
							...[0.5, 0.95, 0.99].map((part) => pick(gaps, part).toFixed(1).padStart(5)),
							pick(gaps, 1).toFixed(0).padStart(4),
							`${late}/${gaps.length}`.padStart(7),
							(work / gaps.length).toFixed(1).padStart(5)
						].join('  ')
					);
					await page.evaluate(() => scrollTo(0, 0));
					await wait(900);
				}
			}
			await session.send('Emulation.setCPUThrottlingRate', { rate: 1 });
			const seen: string[] = [];
			const look = async (name: string) => seen.push(`${name} ${(await contrast(page)).toFixed(1)}`);
			await look('hero');
			await page.locator('button[aria-label=Search]').click();
			await wait(1200);
			await look('search');
			await page.keyboard.press('Escape');
			await wait(900);
			await scroll(300, 300);
			await wait(700);
			await page.locator('button[aria-label=Meadow]').click({ position: { x: 60, y: 40 }, timeout: 5000 });
			await wait(1500);
			await look('title');
			console.log(size.padEnd(8), `${level} ${engine}`.padEnd(12), 'lowest text contrast:', seen.join(', '));
			await context.close();
		}
	}
} finally {
	await browser.close();
	server.kill();
}
