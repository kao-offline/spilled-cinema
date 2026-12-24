import { expect, open, SHOW, test } from './base.ts';

test('search opens over Home, focuses the field and follows a keyboard selection', async ({ page, world }) => {
	await world.signIn();
	await open(page, '/');
	await page.getByRole('link', { name: 'Search', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Search', exact: true });
	const input = dialog.getByRole('combobox');
	await expect(input).toBeFocused();
	await expect(page).toHaveURL('/');
	await input.fill('harbour');
	await expect(dialog.getByRole('option').first()).toContainText('Silent Harbour');
	await input.press('Enter');
	await expect(page).toHaveURL(SHOW);
	await expect(dialog).toHaveCount(0);
});

test('the search shortcut toggles the popup and Escape restores focus', async ({ page, world }) => {
	await world.signIn();
	await open(page, '/');
	const link = page.getByRole('link', { name: 'Search', exact: true });
	await link.focus();
	await page.keyboard.press('Control+k');
	const dialog = page.getByRole('dialog', { name: 'Search', exact: true });
	await expect(dialog.getByRole('combobox')).toBeFocused();
	await page.keyboard.press('Control+k');
	await expect(dialog).toHaveCount(0);
	await expect(link).toBeFocused();
	await page.keyboard.press('Control+k');
	await expect(dialog.getByRole('combobox')).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect(link).toBeFocused();
});
