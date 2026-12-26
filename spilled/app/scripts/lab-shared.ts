import type { Page } from '@playwright/test';
import { spawn } from 'node:child_process';

/** The lab on a build made with `SPILLED_LAB=1 npm run build`. */
export const LAB = 'http://localhost:4330/lab/glass';

export async function serveLab() {
	const server = spawn(process.execPath, ['server/index.ts'], {
		cwd: new URL('..', import.meta.url),
		env: { ...process.env, PORT: '4330', HOST: '127.0.0.1', SPILLED_FIXTURES: '1' },
		stdio: 'ignore'
	});
	for (let tries = 0; tries < 100; tries++) {
		const page = await fetch(LAB).catch(() => undefined);
		if (page?.ok) return server;
		await new Promise((done) => setTimeout(done, 200));
	}
	server.kill();
	throw new Error('The lab did not start. Build it with SPILLED_LAB=1 first.');
}

export const SIZES = {
	phone: { viewport: { width: 412, height: 839 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true },
	desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }
} as const;
export type Size = keyof typeof SIZES;

/** Plays the five motions. `wait` lets time pass, `scroll` goes there in steps. */
export interface Player {
	page: Page;
	wait(milliseconds: number): Promise<void>;
	scroll(to: number, milliseconds: number): Promise<void>;
}

async function middle(page: Page, name: string): Promise<[number, number]> {
	const box = await page.locator(`button[aria-label="${name}"]:visible, button:has-text("${name}"):visible`).first().boundingBox();
	if (!box) throw new Error(`${name} isn't on the page`);
	return [box.x + box.width / 2, box.y + box.height / 2];
}

export const MOTIONS: Record<string, (player: Player) => Promise<void>> = {
	async press({ page, wait }) {
		const [x, y] = await middle(page, 'Play');
		await page.mouse.move(x - 12, y);
		await page.mouse.down();
		await wait(450);
		for (let n = 1; n <= 12; n++) {
			await page.mouse.move(x - 12 + n * 5, y - n * 2);
			await wait(17);
		}
		await wait(250);
		await page.mouse.up();
		await wait(750);
		await page.mouse.down();
		await wait(90);
		await page.mouse.up();
		await wait(600);
	},
	async droplet({ page, wait }) {
		await page.mouse.click(...(await middle(page, 'Downloads')));
		await wait(700);
		await page.mouse.click(...(await middle(page, 'Explore')));
		// Sent back before it arrives.
		await wait(110);
		await page.mouse.click(...(await middle(page, 'Downloads')));
		await wait(700);
		const from = await middle(page, 'Downloads');
		const to = await middle(page, 'Explore');
		await page.mouse.move(...from);
		await page.mouse.down();
		for (let n = 1; n <= 36; n++) {
			await page.mouse.move(from[0] + ((to[0] - from[0]) * n) / 36, from[1]);
			await wait(17);
		}
		await page.mouse.up();
		await wait(650);
	},
	async search({ page, wait }) {
		await page.mouse.click(...(await middle(page, 'Search')));
		await wait(1300);
		await page.keyboard.press('Escape');
		await wait(800);
		await page.mouse.click(...(await middle(page, 'Search')));
		// Closed half way open.
		await wait(130);
		await page.keyboard.press('Escape');
		await wait(800);
	},
	async condense({ page, wait, scroll }) {
		const video = await page.evaluate(() => document.querySelector<HTMLElement>('#video')?.offsetTop ?? 0);
		await scroll(video - 40, 1500);
		await wait(1500);
		await scroll(video - 140, 250);
		await wait(700);
		await scroll(0, 1300);
		await wait(500);
	},
	async poster({ page, wait, scroll }) {
		await scroll(page.viewportSize()!.width < 720 ? 330 : 300, 400);
		await wait(500);
		await page.mouse.click(...(await middle(page, 'Meadow')));
		await wait(1500);
		await page.mouse.click(...(await middle(page, 'Back')));
		await wait(900);
		await page.mouse.click(...(await middle(page, 'Amber Sky')));
		// Turned round half way open.
		await wait(150);
		await page.keyboard.press('Escape');
		await wait(900);
	}
};
