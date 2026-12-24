import { expect, markTab, NEW_SHOW, open, sameTab, SHOW, test } from './base.ts';

const PAGES: [path: string, heading: string][] = [
	['/', 'Spilled Cinema'],
	['/explore', 'Explore'],
	['/library', 'My vault'],
	['/favorites', 'Favorites'],
	['/downloads', 'Downloads'],
	['/search?q=harbour', 'Search'],
	['/source/archive', 'Archive'],
	[SHOW, 'Silent Harbour'],
	['/person/1', ''],
	['/profiles', 'Profiles'],
	['/settings', 'Settings'],
	['/settings/server', ''],
	['/settings/accounts', ''],
	['/account', 'Account'],
	['/settings/security', 'Security'],
	['/history', 'Watch history'],
	['/offline', 'Offline'],
	['/connect', 'Connect a TV'],
	['/control', 'Remote control'],
	[`${SHOW}/artwork`, 'Choose artwork'],
	['/support', '']
];

test('Home recovers from a watchable failure and refreshes a stale cache without a reload', async ({ page, world }) => {
	await world.signIn();
	let watchableRequests = 0;
	let successfulWatchables = 0;
	// Service workers can handle later requests without passing through page.route, especially in WebKit.
	page.on('response', (response) => {
		if (new URL(response.url()).pathname === '/watchable' && response.status() === 200) successfulWatchables++;
	});
	await page.route('**/watchable', async (route) => {
		watchableRequests++;
		if (watchableRequests === 1) await route.fulfill({ status: 500, json: { error: 'Temporary catalogue failure' } });
		else await route.continue();
	});
	const failed = page.waitForResponse((response) => new URL(response.url()).pathname === '/watchable' && response.status() === 500, { timeout: 15_000 });
	const recovered = page.waitForResponse((response) => new URL(response.url()).pathname === '/watchable' && response.status() === 200, { timeout: 15_000 });
	await open(page, '/');
	await (await failed).finished();
	await expect(page.getByRole('heading', { name: /New episodes/ })).toBeVisible();
	await markTab(page);
	const dock = page.getByRole('navigation', { name: 'Main' });
	await dock.getByRole('link', { name: 'Explore' }).click();
	await expect(page).toHaveURL('/explore');
	await dock.getByRole('link', { name: 'Home' }).click();
	await expect(page).toHaveURL('/');
	await (await recovered).finished();
	await expect.poll(() => successfulWatchables).toBeGreaterThan(0);
	await dock.getByRole('link', { name: 'Explore' }).click();
	await expect(page).toHaveURL('/explore');
	await page.evaluate(() => {
		const now = Date.now.bind(Date);
		Date.now = () => now() + 120_000;
	});
	await dock.getByRole('link', { name: 'Home' }).click();
	await expect(page).toHaveURL('/');
	await expect(page.getByRole('heading', { name: /New episodes/ })).toBeVisible();
	expect(await sameTab(page)).toBe(true);
	await expect.poll(() => successfulWatchables).toBeGreaterThan(1);
});

test('SvetSerialu has episode update filters and a persistent Anime switch, without a VidKing tab', async ({ page, world }, testInfo) => {
	await page.request.post('/api/fixture/provider-tabs', { data: {} });
	await open(page, '/source/svetserialu');
	await expect(page.getByRole('navigation', { name: 'Sources' }).getByRole('link', { name: 'VidKing' })).toHaveCount(0);
	const updates = page.getByRole('group', { name: 'Updates', exact: true });
	await expect(updates.getByRole('link', { name: 'New episodes' })).toHaveAttribute('aria-current', 'page');
	await page.screenshot({ path: testInfo.outputPath('svet-provider.png') });
	await updates.getByRole('link', { name: 'Newly subtitled' }).click();
	await expect.poll(async () => (await world.seen('/api/feeds/svetserialu/subtitled-episodes')).length).toBeGreaterThan(0);
	await updates.getByRole('link', { name: 'Newly dubbed' }).click();
	const anime = page.getByRole('switch', { name: 'Anime' });
	await expect(anime).toHaveAttribute('aria-checked', 'false');
	await anime.click();
	await expect(anime).toHaveAttribute('aria-checked', 'true');
	await expect(page.getByRole('main').locator('a[href*="silent-harbour-0"]')).toBeVisible();
	await page.reload();
	await expect(anime).toHaveAttribute('aria-checked', 'true');
	await expect(updates.getByRole('link', { name: 'Newly dubbed' })).toHaveAttribute('aria-current', 'page');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('Bombuj switches Series and Films below the top bar and requests the corresponding feed', async ({ page, world }, testInfo) => {
	await page.request.post('/api/fixture/provider-tabs', { data: {} });
	await open(page, '/source/bombuj');
	const kinds = page.getByRole('group', { name: 'Series or films' });
	await expect(kinds.getByRole('link', { name: 'Films', exact: true })).toHaveAttribute('aria-current', 'page');
	await page.screenshot({ path: testInfo.outputPath('bombuj-provider.png') });
	await kinds.getByRole('link', { name: 'Series', exact: true }).click();
	await expect.poll(async () => (await world.seen('/api/feeds/bombuj/latest-series')).length).toBeGreaterThan(0);
	await expect(page.getByRole('group', { name: 'Updates', exact: true }).getByRole('link', { name: 'New episodes' })).toBeVisible();
	await kinds.getByRole('link', { name: 'Films', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'New films', exact: true })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const [path, heading] of PAGES) {
	test(`${path} is there before scripts run, and starts cleanly`, async ({ page, world, browser, baseURL }) => {
		await world.signIn();
		const html = await (await page.request.get(path)).text();
		expect(html).toContain('<h1');
		if (heading) expect(html).toContain(heading);
		// The first visit chooses the profile, which the server renders Home for.
		await open(page, path);
		await expect.poll(async () => (await page.context().cookies()).some((c) => c.name === 'spilled_profile')).toBe(true);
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
	await expect(page.getByRole('navigation', { name: 'Sources' })).toHaveCount(0);
	await open(page, '/library');
	await page.getByRole('button', { name: /^Show/ }).click();
	await page.getByRole('link', { name: /Silent Harbour, Series/ }).click();
	await expect(page.locator('h1')).toHaveText('Silent Harbour');
	await expect(page.locator('[data-state=not-playable]')).toBeVisible();
	await expect(page.getByRole('link', { name: /^(Play|Resume)/ })).toHaveCount(0);
});

for (const lab of ['/lab/glass', '/lab/ui']) test(`${lab} is not in this build`, async ({ page }) => {
	let loads = 0;
	page.on('request', (r) => r.isNavigationRequest() && loads++);
	await page.goto(lab);
	await expect(page.getByText('Not found')).toBeVisible();
	// After an error the app looks for a newer version. If it doesn't know its own, it reloads for ever.
	expect(loads).toBe(1);
});

test.describe('a title TMDB knows', () => {
	test('has no Play or Download without a file', async ({ page, world }) => {
		await world.signIn();
		await open(page, '/title/tmdb/series/1001');
		await expect(page.locator('[data-state=not-playable]')).toBeVisible();
		await expect(page.getByText('Chapter 1', { exact: false }).first()).toBeVisible();
		await expect(page.getByRole('link', { name: /Play|Resume|Chapter/ })).toHaveCount(0);
		await expect(page.getByRole('button', { name: /^Download/ })).toHaveCount(0);
		// What can't be played isn't offered for the vault either.
		await expect(page.getByRole('button', { name: 'Add to vault' })).toHaveCount(0);
	});

	test('plays the episodes that are here, and saves one to this device', async ({ page, world }, { project }) => {
		await world.signIn();
		await open(page, '/title/tmdb/series/1000');
		await expect(page.getByRole('link', { name: /^Play/ })).toBeVisible();
		await expect(page.getByRole('link', { name: /Chapter/ })).toHaveCount(2);
		// Only the ones that are here.
		await page.getByRole('button', { name: 'Download episodes' }).click();
		const list = page.getByRole('dialog', { name: 'Download' }).getByRole('listitem');
		await expect(list).toHaveCount(2);
		await list.first().getByRole('button').click();
		await expect(page.getByText('Saving to this device.')).toBeVisible();
		await page.keyboard.press('Escape');
		await page.getByRole('button', { name: 'More' }).click();
		await page.getByRole('link', { name: 'Downloads' }).click();
		// Playwright's WebKit on Windows refuses to open its file storage.
		if (project.name === 'iphone') await expect(page.getByText("This browser can't keep videos offline.")).toBeVisible();
		else await expect(page.getByRole('link', { name: /S1 E1 On this device/ })).toBeVisible();
	});

	test('is not an error when an old link asks to play it', async ({ page, world }) => {
		await world.signIn();
		await open(page, '/watch/tmdb/series/1000/s02e01');
		await expect(page.locator('[data-state=not-available]')).toContainText("This isn't in your files.");
		await expect(page.getByRole('alert')).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
	});

	test('does not make TMDB a source in the menu', async ({ page, world }) => {
		await world.signIn();
		await open(page, '/');
		const sources = page.getByRole('navigation', { name: 'Sources' });
		await expect(sources.getByRole('link', { name: 'My files' })).toBeVisible();
		await expect(sources.getByRole('link', { name: 'TMDB' })).toHaveCount(0);
	});
});
