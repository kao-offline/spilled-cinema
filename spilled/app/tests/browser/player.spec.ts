import { expect, markTab, open, sameTab, SHOW, test, WATCH, type Page } from './base.ts';

const time = (page: Page) => page.evaluate(() => document.querySelector('video')?.currentTime ?? 0);
const phase = (page: Page) => page.locator('[data-phase]').getAttribute('data-phase');
/** The controls hide by themselves. A moving mouse brings them back. */
async function control(page: Page, name: string) {
	await page.mouse.move(200 + Math.random() * 40, 200);
	return page.getByRole('button', { name, exact: true });
}
/** Opens one of the two sheets and gives its choices. */
async function choices(page: Page, button: 'Audio' | 'Subtitles' | 'Playback settings', group: string) {
	// One that is on its way out still has its choices.
	await expect(page.locator('[role=dialog][inert]')).toHaveCount(0);
	const close = page.getByRole('button', { name: 'Close' });
	if (!(await close.count())) {
		await (await control(page, button)).click();
		if (button === 'Playback settings') await page.getByRole('button', { name: group }).click();
	}
	return page.getByRole('radiogroup', { name: group }).getByRole('radio');
}
const chosen = async (page: Page, button: 'Audio' | 'Subtitles' | 'Playback settings', group: string) => {
	const all = await choices(page, button, group);
	const text = (await all.and(page.locator('[aria-checked=true]')).textContent()) ?? '';
	await page.getByRole('button', { name: 'Close' }).click();
	return text;
};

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
	await (await control(page, 'Pause')).click();
	await expect
		.poll(async () => (await world.seen('/progress')).length)
		.toBeGreaterThan(0);
});

test('switches the audio language at the same place', async ({ page, world }) => {
	await world.signIn();
	await play(page);
	const from = await chosen(page, 'Audio', 'Audio');
	const lang = from.includes('Czech') ? 'English' : 'Czech';
	const before = await time(page);
	await (await choices(page, 'Audio', 'Audio')).filter({ hasText: lang }).click();
	await page.keyboard.press('Escape');
	await expect.poll(() => chosen(page, 'Audio', 'Audio')).toContain(lang);
	await started(page);
	const after = await time(page);
	expect(after).toBeGreaterThanOrEqual(before - 1);
	expect(after).toBeLessThan(before + 15);
	// The next episode starts in that language.
	await (await control(page, 'Next')).click();
	await expect(page).toHaveURL(/s01e04$/);
	await started(page);
	expect(await chosen(page, 'Audio', 'Audio')).toContain(lang);
});

test('draws subtitles, and keeps them off when turned off', async ({ page, world }) => {
	await world.reset();
	await page.addInitScript(() => localStorage.setItem('spilled-lang', 'en-sub'));
	await play(page, 's01e01');
	const lines = page.locator('[data-cues] p');
	await expect(lines.first()).toBeVisible();
	await (await choices(page, 'Subtitles', 'Subtitles')).filter({ hasText: 'Off' }).click();
	await page.keyboard.press('Escape');
	await expect(lines).toHaveCount(0);
	await (await control(page, 'Next')).click();
	await expect(page).toHaveURL(/s01e02$/);
	await started(page);
	expect(await chosen(page, 'Subtitles', 'Subtitles')).toContain('Off');
});

test('moves on by itself when a source is dead', async ({ page, world }) => {
	await world.reset();
	await world.rule({ path: 'host=alpha', status: 502 });
	await play(page, 's01e01');
	const sources = await choices(page, 'Playback settings', 'Source');
	await expect(sources.filter({ hasText: 'Auto' })).toContainText('Beta');
	await expect(sources.filter({ hasText: /Alpha.*Didn't work here/ }).first()).toBeVisible();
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
	// Its last seconds: the next one announces itself.
	await expect(page.getByRole('heading', { name: /^Up next in \d+ seconds?$/ })).toBeVisible();
	await page.getByRole('button', { name: 'Play now' }).click();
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
	await (await control(page, 'Fullscreen')).click();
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
	await (await control(page, 'Fullscreen')).click();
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

test('the end of an episode waits for whoever cancels the next one', async ({ page, world }) => {
	await world.reset();
	await play(page, 's01e01');
	const near = () => page.evaluate(() => void (document.querySelector('video')!.currentTime = document.querySelector('video')!.duration - 6));
	await near();
	await page.getByRole('button', { name: 'Cancel' }).click();
	await expect(page.getByRole('region', { name: 'Up next' })).toHaveCount(0);
	await expect.poll(() => page.evaluate(() => document.querySelector('video')!.ended), { timeout: 15_000 }).toBe(true);
	await page.waitForTimeout(500);
	await expect(page).toHaveURL(/s01e01$/);
});

test('a source chosen on the page of a film is the one that plays', async ({ page, world }) => {
	await world.reset();
	await open(page, '/title/files/movie/winter-harbour-2');
	await page.getByRole('button', { name: /^Source/ }).click();
	const beta = page.getByRole('radio', { name: /Beta/ }).first();
	await beta.click();
	await page.getByRole('button', { name: 'Close' }).click();
	await page.getByRole('link', { name: 'Play' }).click();
	await started(page);
	expect(await chosen(page, 'Playback settings', 'Source')).toContain('Beta');
});

test('the picture and the subtitles look the way someone chose, in parts of the settings', async ({ page, world }) => {
	await world.reset();
	await play(page, 's01e01');
	await (await control(page, 'Playback settings')).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: 'Screen fit' }).click();
	await dialog.getByRole('radio', { name: /Stretch/ }).click();
	await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('video')!).objectFit)).toBe('fill');
	await dialog.getByRole('radio', { name: /Fill screen/ }).click();
	await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('video')!).objectFit)).toBe('cover');
	// Escape leads one step back, not out.
	await page.keyboard.press('Escape');
	await dialog.getByRole('button', { name: 'Subtitle style' }).click();
	const sample = dialog.getByText('This is how subtitles look');
	const usual = await sample.evaluate((line) => getComputedStyle(line).color);
	await dialog.getByRole('button', { name: 'Color' }).click();
	await dialog.getByRole('radio', { name: 'Yellow' }).click();
	await expect.poll(() => sample.evaluate((line) => getComputedStyle(line).color)).not.toBe(usual);
	await page.reload();
	expect(await page.evaluate(() => [localStorage.getItem('spilled-fit'), localStorage.getItem('spilled-cues')])).toEqual(['fill', 'color:yellow']);
});
