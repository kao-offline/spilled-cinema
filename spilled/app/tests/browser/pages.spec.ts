import { expect, markTab, NEW_SHOW, open, sameTab, SHOW, test } from './base.ts';

const PAGES: [path: string, heading: string][] = [
	['/', 'Spilled Cinema'],
	['/explore', 'Explore'],
	['/library', 'Vault'],
	['/favorites', 'Favorites'],
	['/downloads', 'Downloads'],
	['/search?q=harbour', 'Search'],
	['/source/archive', 'Archive'],
	[SHOW, 'Silent Harbour'],
	['/person/1', ''],
	['/profiles', 'Profiles'],
	['/settings', 'Settings'],
	['/support', '']
];

for (const [path, heading] of PAGES) {
	test(`${path} is there before scripts run, and starts cleanly`, async ({ page, world, browser, baseURL }) => {
		await world.signIn();
		const html = await (await page.request.get(path)).text();
		expect(html).toContain('<h1');
		if (heading) expect(html).toContain(heading);
		// The first visit chooses the profile, which the server renders Home for.
		await open(page, path);
		// What the page holds in the moment it comes alive.
		await page.addInitScript(() => {
			const mark = performance.mark.bind(performance);
			performance.mark = (name, options) => {
				if (name === 'spilled:ready') {
					(window as never as { alive: string }).alive = document.body.innerText;
				}
				return mark(name, options);
			};
		});
		await open(page, path);
		await expect(page.locator('h1').first()).toBeVisible();
		// The same as the server sent: nothing blinks, moves or loads twice.
		const alive = await page.evaluate(() => (window as never as { alive: string }).alive);
		const plain = await browser.newContext({ javaScriptEnabled: false, baseURL });
		await plain.addCookies(await page.context().cookies());
		const still = await plain.newPage();
		await still.goto(path);
		expect(alive).toBe(await still.evaluate(() => document.body.innerText));
		await plain.close();
		// Nothing wider than the screen, or a phone zooms out.
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow).toBeLessThanOrEqual(0);
	});
}

test('a page asks nothing again that came with it', async ({ page, world }) => {
	await world.signIn();
	await world.reset();
	const asked: string[] = [];
	page.on('request', (r) => r.url().includes('/api/feeds') && asked.push(r.url()));
	await open(page, '/');
	await expect(page.getByRole('heading', { name: /New episodes/ })).toBeVisible();
	await page.waitForTimeout(500);
	expect(asked).toEqual([]);
});

test('going back shows the last screen at once, at the same place', async ({ page, world }) => {
	await world.reset();
	await open(page, '/');
	await markTab(page);
	const card = page.getByRole('region').or(page.locator('section')).last().locator('a').first();
	await card.scrollIntoViewIfNeeded();
	await page.evaluate(() => {
		addEventListener('click', () => ((window as never as { left: number }).left = scrollY), true);
	});
	await card.click();
	const y = await page.evaluate(() => (window as never as { left: number }).left);
	expect(y).toBeGreaterThan(300);
	await page.waitForURL(/\/(title|tmdb)\//);
	await expect(page.locator('h1')).not.toHaveText('Spilled Cinema');
	// The server is slow now, and it must not matter.
	await world.rule({ path: '/api/', delay: 3000 });
	const started = Date.now();
	await page.goBack();
	await expect(page.getByRole('heading', { name: /New episodes/ })).toBeVisible({ timeout: 2000 });
	expect(Date.now() - started).toBeLessThan(2500);
	await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y - 50);
	expect(await sameTab(page)).toBe(true);
});

test('an address from the old app still works', async ({ page, world }) => {
	await world.reset();
	await page.goto(`/#/title/files/series/${NEW_SHOW}`);
	await expect(page).toHaveURL(`/title/files/series/${NEW_SHOW}`);
	await expect(page.locator('h1')).toHaveText('Winter Orchard');
});

test('a title that is gone says so', async ({ page, world }) => {
	await world.reset();
	await open(page, '/title/archive/movie/nothing');
	await expect(page.getByText('That title is not on this server any more.')).toBeVisible();
});

test('a slow source does not hold up the page', async ({ page, world }) => {
	await world.rule({ path: '/api/titles/', delay: 2500 });
	const started = Date.now();
	await page.goto(SHOW, { waitUntil: 'commit' });
	expect(Date.now() - started).toBeLessThan(2000);
	await expect(page.locator('h1')).toHaveText('Silent Harbour');
});

test('a server without sources says so and keeps what was saved', async ({ page, world }) => {
	await world.signIn();
	await world.noSources();
	const none = page.getByText('This server has nothing to watch from yet.');
	for (const path of ['/', '/search?q=harbour']) {
		await open(page, path);
		await expect(none).toBeVisible();
	}
	await expect(page.getByRole('navigation', { name: 'Main' }).getByText('My files')).toHaveCount(0);
	await open(page, '/library');
	await page.getByRole('link', { name: /Silent Harbour/ }).click();
	await expect(page.locator('h1')).toHaveText('Silent Harbour');
	await expect(page.getByText(/None of this server's sources has this title/)).toBeVisible();
	await expect(page.getByRole('link', { name: /^(Play|Resume)/ })).toHaveCount(0);
});

test('the glass lab is not in this build', async ({ page }) => {
	let loads = 0;
	page.on('request', (r) => r.isNavigationRequest() && loads++);
	await page.goto('/lab/glass');
	await expect(page.getByText('Not found')).toBeVisible();
	// After an error the app looks for a newer version. If it doesn't know its own, it reloads for ever.
	expect(loads).toBe(1);
});

test.describe('a title TMDB knows', () => {
	test('has no Play or Download without a file', async ({ page, world }) => {
		await world.signIn();
		await open(page, '/title/tmdb/series/1001');
		await expect(page.getByText('There is nothing to play for this title on this server.')).toBeVisible();
		await expect(page.getByText('Chapter 1', { exact: false }).first()).toBeVisible();
		await expect(page.getByRole('link', { name: /Play|Resume|Chapter/ })).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Download' })).toHaveCount(0);
		// It can still be saved for later.
		await expect(page.getByRole('button', { name: /(Add to|Remove from) vault/ })).toBeVisible();
	});

	test('plays the episodes that are here, and saves one to this device', async ({ page, world }, { project }) => {
		await world.signIn();
		await open(page, '/title/tmdb/series/1000');
		await expect(page.getByRole('link', { name: /^Play/ })).toBeVisible();
		await expect(page.getByRole('link', { name: /Chapter/ })).toHaveCount(2);
		await expect(page.getByRole('button', { name: 'Download' })).toHaveCount(2);
		await page.getByRole('button', { name: 'Download' }).first().click();
		await expect(page.getByText('Saving to this device.')).toBeVisible();
		await page.getByRole('link', { name: 'Downloads' }).click();
		const here = page.getByLabel('On this device');
		// Playwright's WebKit on Windows refuses to open its file storage.
		if (project.name === 'iphone') await expect(here.getByText("This browser can't keep videos offline.")).toBeVisible();
		else await expect(here.getByRole('link', { name: /S1 E1/ })).toBeVisible();
	});

	test('is not an error when an old link asks to play it', async ({ page, world }) => {
		await world.signIn();
		await open(page, '/watch/tmdb/series/1000/s02e01');
		await expect(page.locator('[data-state=not-available]')).toHaveText("This isn't in your files.");
		await expect(page.getByRole('alert')).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
	});

	test('does not make TMDB a source in the menu', async ({ page, world }) => {
		await world.signIn();
		await open(page, '/');
		const menu = page.getByRole('navigation', { name: 'Main' });
		await expect(menu.getByText('My files')).toBeVisible();
		await expect(menu.getByText('TMDB')).toHaveCount(0);
	});
});
