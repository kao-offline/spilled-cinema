import { expect, FRESH, NEW_SHOW, open, PASSWORD, PRIVATE, test } from './base.ts';

test('a private server asks for a login, then goes where you were going', async ({ page, world }) => {
	await world.at(PRIVATE).reset();
	await open(page, `${PRIVATE}/search?q=harbour`);
	await expect(page).toHaveURL(/\/login\?next=/);

	await page.getByLabel('Username').fill('Owner ');
	await page.getByLabel('Password').fill('wrong');
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await expect(page.getByRole('alert')).toHaveText("That username and password don't match an account.");

	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByLabel('Password').press('Enter');
	await expect(page).toHaveURL(`${PRIVATE}/search?q=harbour`);
	await expect(page.getByRole('link', { name: /Silent Harbour,? Series/ }).first()).toBeVisible();

	// The session outlives the tab.
	await open(page, PRIVATE);
	await expect(page.getByRole('heading', { name: 'Up Next' })).toBeVisible();
});

test('takes what a password manager filled in without telling the page', async ({ page, world }) => {
	await world.reset();
	await open(page, '/login');
	await page.evaluate((password) => {
		document.querySelector<HTMLInputElement>('[name=username]')!.value = 'owner';
		document.querySelector<HTMLInputElement>('[name=password]')!.value = password;
	}, PASSWORD);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await expect(page).toHaveURL('/');
});

test('fields do not make an iPhone zoom', async ({ page, world }) => {
	await world.reset();
	for (const path of ['/login', '/search']) {
		await open(page, path);
		const sizes = await page
			.locator('input')
			.evaluateAll((inputs) => inputs.map((i) => parseFloat(getComputedStyle(i).fontSize)));
		expect(Math.min(...sizes), path).toBeGreaterThanOrEqual(16);
	}
});

test('a new server is set up from the browser', async ({ page, world }) => {
	await world.at(FRESH).reset();
	await open(page, `${FRESH}/explore`);
	await expect(page).toHaveURL(`${FRESH}/setup`);
	await page.getByLabel('Your name').fill('Nela');
	await page.getByLabel('Username').fill('nela');
	await page.getByLabel('Password').fill('long enough');
	await page.getByRole('button', { name: 'Create account' }).click();
	await expect(page).toHaveURL(`${FRESH}/`);
	await page.goto(`${FRESH}/account`);
	await expect(page.getByText('Nela', { exact: true })).toBeVisible();
});

test("signing out leaves nothing for the next person", async ({ page, world }) => {
	await world.signIn();
	await open(page, '/library');
	await expect(page.getByRole('link', { name: /Silent Harbour, Series/ })).toBeVisible();
	await open(page, '/account');
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page).toHaveURL('/');
	await expect(page.getByText('Nothing in Up Next yet')).toBeVisible();
	await open(page, '/library');
	await expect(page.getByRole('link', { name: /Silent Harbour, Series/ })).toHaveCount(0);
});

test("a second account never sees the first one's titles", async ({ page, world }) => {
	await world.signIn();
	await open(page, '/');
	await expect.poll(async () => (await world.seen('profile-owner/state')).length).toBeGreaterThan(0);
	await world.rule({ path: 'profile-member/state', delay: 1500 });
	await world.signOut();
	await open(page, '/login');
	await page.getByLabel('Username').fill('member');
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await expect(page).toHaveURL('/');
	const profile = () => page.evaluate(() => document.cookie.match(/spilled_profile=([^;]*)/)?.[1]);
	await expect.poll(profile).toBe('profile-member');
	const after = (await world.seen('/api/')).findLastIndex((s) => s.path === '/api/login');
	const late = (await world.seen('/api/')).slice(after).filter((s) => s.path.includes('profile-owner'));
	expect(late).toEqual([]);
});

test('what a guest saved moves into the account', async ({ page, world }) => {
	await world.reset();
	await open(page, `/title/files/series/${NEW_SHOW}`);
	await page.getByRole('button', { name: 'Favorite' }).click();
	await expect(page.getByRole('button', { name: 'Favorite' })).toHaveAttribute('aria-pressed', 'true');
	await open(page, '/login');
	await page.getByLabel('Username').fill('owner');
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await expect(page).toHaveURL('/');
	await expect.poll(async () => (await world.seen('/list')).length).toBeGreaterThan(0);
	await open(page, '/favorites');
	await expect(page.getByRole('link', { name: /Winter Orchard/ })).toBeVisible();
});

test('the wall behind signing in turns into the library of who signed in here before', async ({ page, world }) => {
	await world.signIn();
	await open(page, '/');
	const kept = () => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('spilled-walls') ?? '{}')));
	await expect.poll(kept).toEqual(['owner']);
	await world.signOut();
	await open(page, '/login');
	const wall = () => page.locator('.wall .tile > :not([inert]) img').evaluateAll((all) => [...new Set(all.map((img) => (img as HTMLImageElement).src))].sort());
	const popular = await wall();
	// A server that answered would tell anyone who has an account, and what they watch.
	const asked = async () => (await world.seen('/')).length;
	const before = await asked();
	await page.getByLabel('Username').fill('owne');
	expect(await wall()).toEqual(popular);
	await page.getByLabel('Username').fill('owner');
	await expect.poll(wall).not.toEqual(popular);
	await page.getByLabel('Username').fill('somebody');
	await expect.poll(wall).toEqual(popular);
	expect(await asked()).toBe(before);
});
