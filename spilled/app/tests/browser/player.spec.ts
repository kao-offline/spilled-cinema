import { expect, markTab, open, sameTab, SHOW, test, WATCH, type Page } from './base.ts';

const time = (page: Page) => page.evaluate(() => document.querySelector('video')?.currentTime ?? 0);
const phase = (page: Page) => page.locator('[data-phase]').getAttribute('data-phase');
const source = (page: Page) => page.locator('fieldset button[aria-pressed=true]').last();

/** Opens the player the way people do: from the title, with a click. */
async function play(page: Page, code = 's01e03') {
	await open(page, SHOW);
	await page.locator(`a[href$="/${code}"]`).last().click();
	await started(page);
}
async function started(page: Page) {
	await expect.poll(() => phase(page), { timeout: 30_000 }).toBe('ready');
	const from = await time(page);
	await expect.poll(() => time(page)).toBeGreaterThan(from);
}

test('resumes where it was left, with sound', async ({ page, world }) => {
	await world.signIn();
	await play(page);
	expect(await time(page)).toBeGreaterThanOrEqual(39);
	expect(await time(page)).toBeLessThan(50);
	const muted = await page.evaluate(() => document.querySelector('video')!.muted);
	expect(muted).toBe(false);
	await page.getByRole('button', { name: 'Pause' }).click();
	await expect
		.poll(async () => (await world.seen('/progress')).length)
		.toBeGreaterThan(0);
});

test('switches the audio language at the same place', async ({ page, world }) => {
	await world.signIn();
	await play(page);
	const audio = page.getByRole('combobox', { name: /^Audio/ });
	const from = await audio.inputValue();
	const before = await time(page);
	await audio.selectOption(from === 'cs-dub' ? 'en-sub' : 'cs-dub');
	const lang = from === 'cs-dub' ? 'English' : 'Czech';
	await expect(source(page)).toContainText(lang);
	await started(page);
	const after = await time(page);
	expect(after).toBeGreaterThanOrEqual(before - 1);
	expect(after).toBeLessThan(before + 15);
	// The next episode starts in that language.
	await page.getByRole('button', { name: 'Next', exact: true }).click();
	await expect(page).toHaveURL(/s01e04$/);
	await started(page);
	await expect(source(page)).toContainText(lang);
});

test('draws subtitles, and keeps them off when turned off', async ({ page, world }) => {
	await world.reset();
	await page.addInitScript(() => localStorage.setItem('spilled-lang', 'en-sub'));
	await play(page, 's01e01');
	const lines = page.locator('[data-cues] p');
	await expect(lines.first()).toBeVisible();
	await page.getByRole('combobox', { name: /^Subtitles/ }).selectOption('');
	await expect(lines).toHaveCount(0);
	await page.getByRole('button', { name: 'Next', exact: true }).click();
	await expect(page).toHaveURL(/s01e02$/);
	await started(page);
	await expect(page.getByRole('combobox', { name: /^Subtitles/ })).toHaveValue('');
});

test('moves on by itself when a source is dead', async ({ page, world }) => {
	await world.reset();
	await world.rule({ path: 'host=alpha', status: 502 });
	await play(page, 's01e01');
	await expect(source(page)).toContainText('Beta');
	await expect(page.getByRole('button', { name: /Alpha.*failed/ }).first()).toBeVisible();
});

test('says so when no source works, and tries again', async ({ page, world }) => {
	await world.reset();
	await world.rule({ path: '/play', status: 502, times: 2 });
	await open(page, `${WATCH}/s01e01`);
	await expect(page.getByRole('alert')).toBeVisible();
	await page.getByRole('button', { name: 'Try again' }).click();
	await started(page);
});

test('skips the intro and goes from the credits to the next episode', async ({ page, world }) => {
	await world.reset();
	await play(page, 's01e01');
	await page.getByRole('button', { name: 'Skip recap & intro' }).click();
	await expect.poll(() => time(page)).toBeGreaterThanOrEqual(30);
	await page.evaluate(() => (document.querySelector('video')!.currentTime = 112));
	await markTab(page);
	await page.getByRole('button', { name: 'Next episode' }).click();
	await expect(page).toHaveURL(/s01e02$/);
	await started(page);
	expect(await time(page)).toBeLessThan(30);
	expect(await sameTab(page)).toBe(true);
	// One step back leads to the title, whatever was watched in between.
	await page.goBack();
	await expect(page).toHaveURL(SHOW);
});

test('fullscreen survives the next episode', async ({ page, world }) => {
	await world.reset();
	await play(page, 's01e01');
	await page.getByRole('button', { name: 'Fullscreen' }).click();
	await expect(page.locator('[data-mode]')).toHaveAttribute('data-mode', 'element');
	await page.keyboard.press('n');
	await expect(page).toHaveURL(/s01e02$/);
	await started(page);
	await expect(page.locator('[data-mode]')).toHaveAttribute('data-mode', 'element');
	await page.keyboard.press('f');
	await expect(page.locator('[data-mode]')).toHaveAttribute('data-mode', 'off');
});

test('turns sideways where pages cannot go fullscreen, as on iPhone', async ({ page, world }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.addInitScript(() => {
		const proto = Element.prototype as unknown as Record<string, unknown>;
		delete proto.requestFullscreen;
		delete proto.webkitRequestFullscreen;
	});
	await world.reset();
	await play(page, 's01e01');
	const player = page.getByRole('region', { name: 'Player' });
	await page.getByRole('button', { name: 'Fullscreen' }).click();
	await expect(page.locator('[data-mode]')).toHaveAttribute('data-mode', 'page');
	const box = () => player.evaluate((e) => e.getBoundingClientRect().toJSON());
	const drawn = () => player.evaluate((e) => [e.clientWidth, e.clientHeight]);
	expect(await box()).toMatchObject({ x: 0, y: 0, width: 390, height: 844 });
	expect(await drawn()).toEqual([844, 390]);
	// Now the phone itself is turned: nothing to turn any more.
	await page.setViewportSize({ width: 844, height: 390 });
	await expect.poll(drawn).toEqual([844, 390]);
	expect(await player.evaluate((e) => getComputedStyle(e).transform)).toBe('none');
	expect(await box()).toMatchObject({ x: 0, y: 0, width: 844, height: 390 });
	await page.keyboard.press('Escape');
	await expect(page.locator('[data-mode]')).toHaveAttribute('data-mode', 'off');
	expect(page.url()).toContain('/watch/');
});

test('a finished download plays from the server', async ({ page, world }) => {
	await world.signIn();
	await open(page, '/downloads');
	await page.getByRole('link', { name: 'Fixture film' }).click();
	await started(page);
});
