import { expect, open, SHOW, test, type Page } from './base.ts';
import type { Locator } from '@playwright/test';

/**
 * How much the words of the page still show through a piece of glass, as the most contrast
 * between a picture with them and one without. Its own words and icons are left out.
 */
async function contrast(page: Page, glass: Locator) {
	await glass.locator('.content').first().evaluate((content) => (content.style.visibility = 'hidden'));
	/** Once nothing moves any more: the same picture twice. */
	const shot = async () => {
		for (let before = ''; ; ) {
			const box = (await glass.boundingBox())!;
			const edge = Math.min(box.height / 2, 30);
			const clip = { x: box.x + edge, y: box.y + 8, width: box.width - 2 * edge, height: box.height - 16 };
			const now = (await page.screenshot({ clip, animations: 'allow' })).toString('base64');
			if (now === before) return now;
			before = now;
			await page.waitForTimeout(150);
		}
	};
	const words = page.locator('#words');
	const seen = await shot();
	await words.evaluate((element) => (element.style.color = 'transparent'));
	const without = await shot();
	await words.evaluate((element) => (element.style.color = ''));
	return page.evaluate(
		async (pictures) => {
			const [a, b] = await Promise.all(
				pictures.map(async (data) => {
					const image = new Image();
					image.src = `data:image/png;base64,${data}`;
					await image.decode();
					const canvas = document.createElement('canvas');
					[canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
					const context = canvas.getContext('2d')!;
					context.drawImage(image, 0, 0);
					return context.getImageData(0, 0, canvas.width, canvas.height).data;
				})
			);
			const linear = (n: number) => (n <= 10 ? n / 3295 : ((n / 255 + 0.055) / 1.055) ** 2.4);
			const light = (d: Uint8ClampedArray, i: number) =>
				0.2126 * linear(d[i]!) + 0.7152 * linear(d[i + 1]!) + 0.0722 * linear(d[i + 2]!);
			let most = 1;
			for (let i = 0; i < a!.length; i += 4) {
				const [one, two] = [light(a!, i), light(b!, i)];
				most = Math.max(most, (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05));
			}
			return most;
		},
		[seen, without]
	);
}

for (const level of ['full', 'simple', 'solid']) {
	test(`no words of the page read through the dock, with ${level} glass`, async ({ page, world }) => {
		await world.reset();
		await page.addInitScript(
			(level) => localStorage.setItem('spilled-glass', JSON.stringify({ level, at: Date.now() })),
			level
		);
		await open(page, '/account');
		await page.locator('main').evaluate((main) => {
			const words = document.createElement('div');
			words.id = 'words';
			words.style.cssText = 'font: 600 28px/34px sans-serif; color: white';
			words.textContent = 'WALM Hill numbers 0123 '.repeat(900);
			main.append(words);
		});
		const dock = page.getByRole('navigation', { name: 'Main' });
		await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight - innerHeight * 3));
		// Small after the way down, then full size after a bit of the way up.
		for (const by of [30, -60]) {
			await page.evaluate((by) => scrollBy(0, by), by);
			await page.waitForTimeout(800);
			expect(await contrast(page, dock)).toBeLessThan(1.3);
		}
	});
}

test('words do not read through a sheet', async ({ page, world }) => {
	await world.reset();
	await open(page, SHOW);
	await page.locator('main').evaluate((main) => {
		const words = document.createElement('div');
		words.id = 'words';
		words.style.cssText = 'position:absolute; inset:0; font: 600 28px/34px sans-serif; color: white; overflow:hidden';
		words.textContent = 'WALM Hill numbers 0123 '.repeat(400);
		main.append(words);
	});
	await page.getByRole('button', { name: 'More' }).click();
	await page.waitForTimeout(1200);
	expect(await contrast(page, page.getByRole('dialog').locator('.glass').first())).toBeLessThan(1.3);
});
