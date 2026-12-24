import { expect, markTab, open, sameTab, test } from './base.ts';

const phone = (name: string) => name !== 'desktop';

test('the settings open over the page, and going back closes them', async ({ page, world }, { project }) => {
	await world.signIn();
	await open(page, '/account');
	await markTab(page);
	await page.getByRole('main').getByRole('link', { name: 'Settings' }).click();
	const popup = page.getByRole('dialog', { name: 'Settings' });
	await expect(popup).toBeVisible();
	await expect(page).toHaveURL('/settings');
	await expect(page.locator('h1')).toHaveText('Account');

	await popup.getByRole('link', { name: 'Appearance' }).click();
	await expect(page).toHaveURL('/settings/appearance');
	await expect(popup.getByRole('heading', { name: 'Appearance' })).toBeVisible();
	// Choices open in place, not in another sheet.
	const glass = popup.getByRole('button', { name: /^Glass/ });
	await glass.click();
	await expect(glass).toHaveAttribute('aria-expanded', 'true');
	await popup.getByRole('radio', { name: /^Solid/ }).click();
	await expect(glass).toContainText('Solid');
	await expect(page.getByRole('dialog')).toHaveCount(1);

	// A phone goes back to the list of parts first.
	await page.goBack();
	if (phone(project.name)) {
		await expect(page).toHaveURL('/settings');
		await expect(popup.getByRole('link', { name: 'Security' })).toBeVisible();
		await page.goBack();
	}
	await expect(popup).toHaveCount(0);
	await expect(page).toHaveURL('/account');
	expect(await sameTab(page)).toBe(true);
});

test('closing the settings from deep inside leads to where they were opened', async ({ page, world }) => {
	await world.signIn();
	await open(page, '/explore');
	await page.getByRole('link', { name: 'Account' }).first().click();
	await page.getByRole('main').getByRole('link', { name: 'Security' }).click();
	const popup = page.getByRole('dialog', { name: 'Settings' });
	await expect(popup.getByRole('button', { name: 'Add a passkey' })).toBeVisible();
	await popup.getByRole('button', { name: 'Close' }).click();
	await expect(popup).toHaveCount(0);
	await expect(page).toHaveURL('/account');
	await page.goBack();
	await expect(page.locator('h1')).toHaveText('Explore');
});

test('an address inside the settings works by itself', async ({ page, world }) => {
	await world.signIn('member');
	await open(page, '/account/security');
	await expect(page).toHaveURL('/settings/security');
	await expect(page.getByRole('button', { name: 'Add a passkey' })).toBeVisible();
	// Only the owner may see these.
	await open(page, '/settings/accounts');
	await expect(page.getByText('Only for the owner')).toBeVisible();
	await page.getByRole('button', { name: 'Close' }).click();
	await expect(page).toHaveURL('/');
});

test('Security, People and the server show what is in them', async ({ page, world }) => {
	await world.signIn();
	await open(page, '/account');
	await page.getByRole('main').getByRole('link', { name: 'Settings' }).click();
	const popup = page.getByRole('dialog', { name: 'Settings' });
	const all = popup.getByRole('link', { name: 'All settings' });
	const visit = async (name: string) => {
		if (await all.isVisible()) await all.click();
		await popup.getByRole('link', { name }).click();
	};
	// Twice: the second time what was asked before is refreshed.
	for (let n = 0; n < 2; n++) {
		await visit('Security');
		await expect(popup.getByRole('button', { name: 'Add a passkey' })).toBeVisible();
		await visit('People');
		await expect(popup.getByRole('heading', { name: 'New account' })).toBeVisible();
		await visit('Spilled Server');
		await expect(popup.getByLabel('Name', { exact: true })).toBeVisible();
	}
});

test('the audio language can be chosen, and is kept', async ({ page, world }, testInfo) => {
	await world.signIn();
	await open(page, '/settings/playback');
	const audio = page.getByRole('button', { name: /^Audio/ });
	await audio.click();
	await page.waitForTimeout(400);
	await page.screenshot({ path: testInfo.outputPath('audio.png') });
	await page.getByRole('radiogroup', { name: 'Audio' }).getByRole('radio', { name: 'Czech' }).click();
	await expect(audio).toContainText('Czech');
	await page.reload();
	await expect(audio).toContainText('Czech');
});
