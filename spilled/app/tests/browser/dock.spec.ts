import { expect, open, test } from './base.ts';

/** Real fingers, which Playwright's own `tap` is too precise for. Chrome only. */
test('the small dock answers the first tap, also when the finger slips', async ({ page, world }) => {
	await world.signIn();
	const session = await page.context().newCDPSession(page);
	const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
		session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
	const drag = async (from: [number, number], by: [number, number]) => {
		await touch('touchStart', ...from);
		for (let n = 1; n <= 6; n++) await touch('touchMove', from[0] + (by[0] * n) / 6, from[1] + (by[1] * n) / 6);
		await touch('touchEnd');
	};
	const dock = page.getByRole('navigation', { name: 'Main' });
	const vault = dock.getByRole('link', { name: 'Vault' });

	const shrink = async () => {
		await open(page, '/');
		await drag([200, 650], [0, -400]);
		await expect.poll(async () => (await dock.boundingBox())!.width).toBeLessThan(300);
		const { x, y, width, height } = (await vault.boundingBox())!;
		return [x + width / 2, y + height / 2] as [number, number];
	};

	for (const slip of [[0, 0], [20, 2], [4, -25], [-4, 20]] as [number, number][]) {
		await drag(await shrink(), slip);
		await expect(page, `slipped by ${slip}`).toHaveURL('/library');
		// One tap is one step: going back leads straight to Home.
		await page.goBack();
		await expect(page).toHaveURL('/');
	}

	// Pulling away takes it back, and the page stays where it was.
	const at = await shrink();
	// The page may still glide from the swipe.
	const top = () => page.evaluate(() => scrollY);
	let before = -1;
	await expect.poll(async () => { const now = await top(); const still = now === before; before = now; return still; }, { intervals: [300] }).toBe(true);
	await drag(at, [0, -200]);
	await page.waitForTimeout(700);
	await expect(page).toHaveURL('/');
	expect(await top()).toBe(before);
});
