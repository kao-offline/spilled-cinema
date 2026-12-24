import { expect, markTab, NEW_SHOW, open, sameTab, SHOW, test } from './base.ts';

test('a favourite shows at once and is taken back when the server refuses', async ({ page, world }) => {
	await world.signIn();
	await open(page, SHOW);
	const heart = page.getByRole('button', { name: 'Favorite' });
	await expect(heart).toHaveAttribute('aria-pressed', 'false');
	await world.rule({ path: '/list', delay: 1000, status: 422 });
	await heart.click();
	await expect(heart).toHaveAttribute('aria-pressed', 'true', { timeout: 300 });
	await expect(heart).toHaveAttribute('aria-pressed', 'false');
	await expect(page.getByText(/That change was undone/)).toBeVisible();
});

test('"Up Next" shows the picture of the episode, from the first paint', async ({ page, world }) => {
	await world.signIn();
	const card = page.locator('[data-up-next] a', { hasText: 'Silent Harbour' }).locator('img');
	await open(page, '/');
	// The third episode. The series itself has picture 0.
	await expect(card).toHaveAttribute('src', /wide-2\.jpg/);
	expect((await (await page.request.get('/seed')).json()).upNext[0].still).toContain('wide-2.jpg');
	// Also once the whole vault is there, and where Home sent nothing along.
	await page.waitForTimeout(500);
	await expect(card).toHaveAttribute('src', /wide-2\.jpg/);
	await open(page, '/library');
	await expect(page.locator('main ul a', { hasText: 'Silent Harbour' }).first().locator('img')).toHaveAttribute('src', /wide-2\.jpg/);
});

test('looking at a title saves nothing, the plus does and says so', async ({ page, world }) => {
	await world.signIn();
	await open(page, '/search?q=winter%20orchard');
	await page.getByRole('link', { name: /Winter Orchard/ }).first().click();
	await expect(page).toHaveURL(/\/title\//);
	const add = page.getByRole('button', { name: 'Add to vault' });
	await expect(add).toBeVisible();
	await page.waitForTimeout(500);
	expect(await world.seen('/list')).toHaveLength(0);

	await add.click();
	await expect(page.getByRole('status')).toContainText('Winter Orchard is in your vault');
	const remove = page.getByRole('button', { name: 'Remove from vault' });
	await expect.poll(async () => (await world.seen('/list')).length).toBe(1);
	await remove.click();
	await expect(page.getByRole('status')).toContainText('Winter Orchard is out of your vault');
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(remove).toBeVisible();
	await expect(page.getByRole('status')).toHaveText('');
});

test('only what can be played shows, and the rest of the vault stands apart', async ({ page, world }) => {
	await world.signIn();
	await world.ownFiles();
	const playable = async () => {
		const answer = await page.request.get('/watchable');
		return ((await answer.json()) as { slug: string; provider: string }[]).map((t) => `/title/${t.provider}/`);
	};
	const [from] = await playable();
	for (const path of ['/', '/explore', '/search?q=harbour']) {
		await open(page, path);
		await expect(page.locator('main ul a').first()).toBeVisible();
		await page.waitForTimeout(500);
		const leads = await page.locator('main ul a').evaluateAll((all) => all.map((a) => a.getAttribute('href')!));
		expect(leads.filter((href) => !href.startsWith(from!) && !href.startsWith(from!.replace('title', 'watch'))), path).toEqual([]);
	}
	await open(page, '/library');
	const others = page.getByRole('region', { name: 'Not on this server' });
	await expect(others.getByRole('link')).toHaveCount(0);
	await others.getByRole('button', { name: /^Show/ }).click();
	await others.getByRole('link').first().click();
	await expect(page.locator('[data-state=not-playable]')).toContainText('Not on this server');
	await expect(page.getByRole('link', { name: /^(Play|Resume)/ })).toHaveCount(0);
});

for (const how of ['hover', 'focus', 'touch'] as const) {
	test(`${how} fetches a title before it is opened`, async ({ browser, baseURL }) => {
		const context = await browser.newContext({ hasTouch: how === 'touch', baseURL });
		const page = await context.newPage();
		await page.request.post('/api/fixture/reset', { data: {} });
		await open(page, '/search?q=winter%20orchard');
		await markTab(page);
		const link = page.getByRole('link', { name: /Winter Orchard/ }).first();
		const asked = page.waitForRequest((r) => /\/api\/titles\/.*winter-orchard/.test(r.url()));
		if (how === 'hover') await link.hover();
		if (how === 'focus') await link.focus();
		if (how === 'touch') await link.dispatchEvent('touchstart');
		await asked;
		expect(page.url()).toContain('/search');
		expect(await sameTab(page)).toBe(true);
		await context.close();
	});
}

test('a change made without a connection is sent later', async ({ page, context, world }) => {
	await world.signIn();
	await open(page, SHOW);
	await expect(page.getByRole('link', { name: /^Resume/ })).toBeVisible();
	await context.setOffline(true);
	await page.getByRole('button', { name: 'Favorite' }).click();
	await page.waitForTimeout(500);
	await expect(page.getByRole('button', { name: 'Favorite' })).toHaveAttribute('aria-pressed', 'true');
	await context.setOffline(false);
	await expect.poll(async () => (await world.seen('/list')).length).toBe(1);
});
