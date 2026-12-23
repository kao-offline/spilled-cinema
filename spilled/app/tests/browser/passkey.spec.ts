import { expect, open, test } from './base.ts';

test('a passkey is added, signs in, and can be removed', async ({ page, world }) => {
	const devtools = await page.context().newCDPSession(page);
	await devtools.send('WebAuthn.enable');
	const { authenticatorId } = await devtools.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true,
			automaticPresenceSimulation: true
		}
	});
	await world.signIn();
	await open(page, '/settings/security');
	await page.getByRole('button', { name: 'Add a passkey' }).click();
	await expect(page.getByRole('status')).toHaveText('Passkey added.');
	await expect(page.getByRole('listitem').filter({ hasText: 'Windows' })).toBeVisible();
	const { credentials } = await devtools.send('WebAuthn.getCredentials', { authenticatorId });
	expect(credentials).toHaveLength(1);

	await open(page, '/account');
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page).toHaveURL('/');
	await page.getByRole('link', { name: 'Account' }).first().click();
	await page.getByRole('link', { name: 'Sign in' }).first().click();
	// iPhone browsers only open the sheet straight from a tap, so nothing may be
	// asked of the server in between.
	await expect.poll(async () => (await world.seen('login/options')).length).toBeGreaterThan(0);
	const before = (await world.seen('/api/passkey')).length;
	await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
	await expect(page).toHaveURL('/');
	await expect(page.getByRole('heading', { name: 'Up Next' })).toBeVisible();
	expect((await world.seen('/api/passkey')).slice(before)[0]!.path).toContain('login/verify');

	await open(page, '/settings/security');
	await page.getByRole('listitem').filter({ hasText: 'Windows' }).getByRole('button').click();
	await expect(page.getByRole('status')).toHaveText('Passkey removed.');
	await expect(page.getByRole('listitem').filter({ hasText: 'Windows' })).toHaveCount(0);
});
