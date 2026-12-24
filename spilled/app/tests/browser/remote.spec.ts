import { createServer, type ServerResponse } from 'node:http';
import { expect, open, test, type Page } from './base.ts';

test.use({ viewport: { width: 1920, height: 1080 } });
test.beforeEach(async ({ context, baseURL, world }) => {
	await context.addCookies([{ name: 'spilled_tv', value: 'on', url: baseURL! }]);
	await world.signIn();
});

const setup = (page: Page) => page.getByRole('dialog', { name: 'Set up a remote' });
const asks = (page: Page, button: string) =>
	expect(setup(page).getByRole('heading')).toHaveText(`Press ${button}`);
async function begin(page: Page) {
	await open(page, '/settings/devices');
	await page.getByRole('button', { name: /Set up a remote/ }).click();
	await asks(page, 'Up');
}

/** Stands in for `spilled/ir`, which only runs beside a receiver. */
async function receiver() {
	let hears: ServerResponse | undefined;
	let kept: Record<string, unknown> = {};
	const server = createServer((req, res) => {
		res.setHeader('access-control-allow-origin', req.headers.origin ?? '*');
		res.setHeader('access-control-allow-headers', 'content-type');
		res.setHeader('access-control-allow-methods', 'GET, POST, DELETE');
		if (req.method === 'OPTIONS') return void res.writeHead(204).end();
		if (req.url === '/learn') {
			hears = res;
			res.writeHead(200, { 'content-type': 'text/event-stream' }).write(': ready\n\n');
			return void res.on('close', () => (hears = undefined));
		}
		let body = '';
		req.on('data', (part) => (body += part));
		req.on('end', () => {
			if (req.method === 'POST') kept = JSON.parse(body);
			if (req.method === 'DELETE') kept = {};
			res.setHeader('content-type', 'application/json');
			res.end(JSON.stringify({ receiver: true, learned: Object.keys(kept).length }));
		});
	});
	await new Promise<void>((done) => server.listen(8766, '127.0.0.1', done));
	return {
		press: (code: string) => hears!.write(`data: ${JSON.stringify({ code, protocol: 'nec' })}\n\n`),
		hears: () => Boolean(hears),
		drop: () => hears!.destroy(),
		kept: () => kept,
		close: () => {
			server.closeAllConnections();
			return new Promise((done) => server.close(done));
		}
	};
}

test('an infrared remote is learned button by button', async ({ page }, testInfo) => {
	const ir = await receiver();
	try {
		await begin(page);
		await expect.poll(ir.hears).toBe(true);
		await page.waitForTimeout(400);
		await page.screenshot({ path: testInfo.outputPath('remote-first.png') });
		ir.press('0x1');
		await asks(page, 'Down');
		// The same button again isn't Down.
		ir.press('0x1');
		await expect(setup(page).getByRole('status')).toContainText('already Up');
		await asks(page, 'Down');
		for (const [code, next] of [['0x2', 'Left'], ['0x3', 'Right'], ['0x4', 'OK'], ['0x5', 'Back'], ['0x6', 'Home']] as const) {
			ir.press(code);
			await asks(page, next);
		}
		await page.waitForTimeout(400);
		await page.screenshot({ path: testInfo.outputPath('remote-optional.png') });
		// Right skips, Left goes back.
		ir.press('0x4');
		await asks(page, 'Menu');
		ir.press('0x3');
		await asks(page, 'Home');
		ir.press('0x7');
		await asks(page, 'Menu');
		ir.press('0x5');
		await expect(setup(page)).toHaveCount(0);
		await expect(page.getByText('Your remote is ready')).toBeVisible();
		expect(Object.keys(ir.kept()).sort()).toEqual(['back', 'down', 'home', 'left', 'ok', 'right', 'up']);
		expect(ir.kept()).toMatchObject({ up: { code: '0x1', protocol: 'nec' } });
		// The receiver is let go, or its keys would stay quiet.
		await expect.poll(ir.hears).toBe(false);
		await page.getByRole('button', { name: 'Forget my remote' }).click();
		await expect(page.getByText('Remote forgotten')).toBeVisible();
		expect(ir.kept()).toEqual({});
	} finally {
		await ir.close();
	}
});

test('a keyboard can leave, and a lost receiver says so', async ({ page }) => {
	const ir = await receiver();
	try {
		await begin(page);
		await expect.poll(ir.hears).toBe(true);
		await page.keyboard.press('Escape');
		await expect(setup(page)).toHaveCount(0);
		await expect(page.getByRole('button', { name: /Set up a remote/ })).toBeFocused();
		await expect.poll(ir.hears).toBe(false);
		await page.waitForTimeout(500);
		await page.keyboard.press('Enter');
		await expect.poll(ir.hears).toBe(true);
		ir.drop();
		await expect(setup(page).getByRole('heading')).toHaveText("That didn't work");
		expect(ir.kept()).toEqual({});
	} finally {
		await ir.close();
	}
});

test('without a receiver it learns the keys a remote sends', async ({ page }) => {
	await begin(page);
	// The receiver has to be ruled out first.
	await page.waitForTimeout(1700);
	const keys = ['w', 's', 'a', 'd', 'e', 'q'];
	for (const [n, next] of ['Down', 'Left', 'Right', 'OK', 'Back', 'Home'].entries()) {
		await page.keyboard.press(keys[n]!);
		await asks(page, next);
	}
	await page.keyboard.press('e');
	await expect(setup(page)).toHaveCount(0);

	await open(page, '/');
	const dock = page.getByRole('navigation', { name: 'Main' });
	await expect(page.locator('[data-up-next] a').first()).toBeFocused();
	await page.keyboard.press('a');
	await expect(dock.getByRole('link', { name: 'Home' })).toBeFocused();
	await page.keyboard.press('s');
	await page.keyboard.press('e');
	await expect(page).toHaveURL('/library');
	await page.keyboard.press('q');
	await expect(page).toHaveURL('/');
	// In a field they are letters.
	await open(page, '/search');
	const field = page.getByRole('main').locator('input').first();
	await field.focus();
	await page.keyboard.type('was');
	await expect(field).toHaveValue('was');
});
