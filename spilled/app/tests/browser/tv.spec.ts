import { expect, open, SHOW, test, WATCH } from './base.ts';

// A remote only has arrows, OK and back.
test.use({ viewport: { width: 1920, height: 1080 } });
test.beforeEach(async ({ context, baseURL }) => {
	await context.addCookies([{ name: 'spilled_tv', value: 'on', url: baseURL! }]);
});

test('TV navigation stays on the left and uses vertical remote movement', async ({ page, world }, testInfo) => {
	await world.signIn();
	await open(page, '/');
	const first = page.locator('[data-up-next] a').first();
	const dock = page.getByRole('navigation', { name: 'Main' });
	await expect(first).toBeFocused();
	await expect(dock).toBeVisible();
	const rail = (await dock.boundingBox())!;
	expect(rail.x + rail.width).toBeLessThan(400);
	expect(rail.height).toBeGreaterThan(rail.width);
	expect((await first.boundingBox())!.x).toBeGreaterThan(rail.x + rail.width);
	await page.screenshot({ path: testInfo.outputPath('tv-home.png') });

	await page.keyboard.press('ArrowLeft');
	await expect(dock.getByRole('link', { name: 'Home' })).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(first).toBeFocused();
	await expect(dock).toBeVisible();

	await page.keyboard.press('ArrowLeft');
	await expect(dock.getByRole('link', { name: 'Home' })).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(dock.getByRole('link', { name: 'Vault' })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL('/library');
	await expect(dock).toBeVisible();
	await expect(page.getByRole('main').locator(':focus')).toHaveCount(1);
});

test('every place in the dock can be used with a remote', async ({ page, world }) => {
	await world.signIn();
	for (const path of ['/library', '/favorites', '/explore', '/account', SHOW]) {
		await open(page, path);
		const focus = page.getByRole('main').locator(':focus');
		await expect(focus, path).toHaveCount(1);
		const before = await focus.evaluate((element) => element.outerHTML);
		await page.keyboard.press('ArrowDown');
		await expect
			.poll(() => page.evaluate(() => document.activeElement?.outerHTML), { message: path })
			.not.toBe(before);
		// What has the focus is on the screen, with its ring.
		const box = (await page.locator(':focus').boundingBox())!;
		await expect.poll(async () => (await page.locator(':focus').boundingBox())!.y, { message: path }).toBeLessThan(1080);
		expect(box.x, path).toBeGreaterThanOrEqual(0);
		expect(await page.locator(':focus').evaluate((e) => e.matches(':focus-visible')), path).toBe(true);
	}
});

test('a sheet takes the focus and gives it back', async ({ page, world }) => {
	await world.signIn();
	await open(page, SHOW);
	const more = page.getByRole('button', { name: 'More', exact: true });
	await more.focus();
	await page.keyboard.press('Enter');
	const sheet = page.getByRole('dialog');
	await expect(sheet.locator(':focus')).toHaveCount(1);
	for (let n = 0; n < 12; n++) await page.keyboard.press('ArrowDown');
	await expect(sheet.locator(':focus')).toHaveCount(1);
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);
	await expect(more).toBeFocused();
});

test('the player answers to the remote', async ({ page, world }) => {
	await world.reset();
	await open(page, `${WATCH}/s01e01`);
	const video = page.locator('video');
	const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime);
	await expect.poll(time, { timeout: 30_000 }).toBeGreaterThan(0.5);
	// While the controls show, left and right go through them.
	await expect(page.getByRole('button', { name: 'Pause' })).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(page.getByRole('button', { name: 'Pause' })).not.toBeFocused();
	// Once they are gone, they jump, and OK pauses at once.
	await expect(page.getByRole('button', { name: 'Pause' })).toBeHidden();
	const before = await time();
	await page.keyboard.press('ArrowRight');
	expect(await time()).toBeGreaterThan(before + 8);
	await expect(page.getByRole('button', { name: 'Pause' })).toBeHidden({ timeout: 10_000 });
	await page.keyboard.press('Enter');
	await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
	await page.keyboard.press('Enter');
	await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);
});

test.describe('switched on from the settings', () => {
	test('the dock becomes the rail, also after scrolling changed its size', async ({ page, world, context, baseURL }, testInfo) => {
		await context.addCookies([{ name: 'spilled_tv', value: 'off', url: baseURL! }]);
		await world.signIn();
		await open(page, '/');
		const dock = page.getByRole('navigation', { name: 'Main' });
		const before = (await dock.boundingBox())!;
		expect(before.width).toBeGreaterThan(before.height);
		await page.mouse.move(960, 500);
		await page.mouse.wheel(0, 600);
		await expect.poll(async () => (await dock.boundingBox())!.width).toBeLessThan(before.width - 20);

		await dock.getByRole('link', { name: 'Account' }).click();
		await page.getByRole('main').getByRole('link', { name: 'Settings' }).click();
		const popup = page.getByRole('dialog', { name: 'Settings' });
		await popup.getByRole('link', { name: 'Devices' }).click();
		await popup.getByText('TV mode').click();
		await expect(page.locator('html')).toHaveAttribute('data-size', 'tv');

		const rail = async () => (await dock.boundingBox())!;
		await expect.poll(async () => (await rail()).height > (await rail()).width).toBe(true);
		expect((await rail()).x + (await rail()).width).toBeLessThan(400);
		// Every place and its label fits inside.
		const box = await rail();
		for (const link of await dock.getByRole('link').all()) {
			const item = (await link.boundingBox())!;
			expect(item.y).toBeGreaterThanOrEqual(box.y);
			expect(item.y + item.height).toBeLessThanOrEqual(box.y + box.height + 1);
			expect(await link.locator('span.type-dock').evaluate((e) => [e.scrollWidth <= e.clientWidth, getComputedStyle(e).opacity])).toEqual([true, '1']);
		}
		await page.screenshot({ path: testInfo.outputPath('tv-switched.png') });
	});
});
