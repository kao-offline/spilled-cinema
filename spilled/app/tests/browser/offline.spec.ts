import { createServer, request, type Server } from 'node:http';
import { expect, NEW_SHOW, open, SHOW, test, type Page } from './base.ts';

const controlled = (page: Page) =>
	page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');

/** A server that can pretend to be the next release: same app, other version. */
async function releases(target: string) {
	const { version } = (await (await fetch(`${target}/_app/version.json`)).json()) as { version: string };
	let current = version;
	const server: Server = createServer((req, res) => {
		// The app underneath never changes, so it must not say "not modified".
		const { 'if-none-match': _a, 'if-modified-since': _b, ...asked } = req.headers;
		const headers = { ...asked, 'accept-encoding': 'identity' };
		const out = request(`${target}${req.url}`, { method: req.method, headers }, (answer) => {
			const chunks: Buffer[] = [];
			answer.on('data', (chunk: Buffer) => chunks.push(chunk));
			answer.on('end', () => {
				const text = /html|javascript|json/.test(answer.headers['content-type'] ?? '');
				let body = Buffer.concat(chunks);
				if (text) body = Buffer.from(body.toString().replaceAll(version, current));
				const rest = { ...answer.headers };
				for (const name of ['content-length', 'transfer-encoding', 'etag', 'last-modified']) {
					delete rest[name];
				}
				res.writeHead(answer.statusCode!, { ...rest, 'content-length': body.length }).end(body);
			});
		});
		out.on('error', () => res.destroy());
		req.pipe(out);
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as { port: number };
	return {
		origin: `http://localhost:${port}`,
		version,
		publish: (next: string) => (current = next),
		close: () => {
			server.closeAllConnections();
			server.close();
		}
	};
}
const caches_ = (page: Page) => page.evaluate(() => caches.keys());

test('opens without a connection, on any page seen before', async ({ page, context, world }) => {
	await world.signIn();
	await open(page, '/');
	await controlled(page);
	await open(page, SHOW);
	await expect(page.locator('h1')).toHaveText('Silent Harbour');
	// What the page keeps for later is written in the background.
	await page.waitForTimeout(500);
	await context.setOffline(true);
	await open(page, SHOW);
	await expect(page.locator('h1')).toHaveText('Silent Harbour');
	await page.goto('/library');
	await expect(page).toHaveURL('/library');
	await expect(page.getByRole('link', { name: /Silent Harbour, Series/ })).toBeVisible();
	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'Up Next' })).toBeVisible();
	await context.setOffline(false);
});

test('a new release is there on the next visit, never the old page', async ({ page, world, baseURL }) => {
	await world.reset();
	const app = await releases(baseURL!);
	try {
		await open(page, app.origin);
		await controlled(page);
		expect(await page.content()).toContain(app.version);
		app.publish('release-2');
		await open(page, app.origin);
		expect(await page.content()).toContain('release-2');
		await expect.poll(() => caches_(page)).toContain('spilled-app-release-2');
		app.publish('release-3');
		await open(page, app.origin);
		expect(await page.content()).toContain('release-3');
		// Chrome picks its own moment to look for a new worker. Don't wait for it here.
		await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update());
		await expect.poll(() => caches_(page)).toEqual(['spilled-app-release-2', 'spilled-app-release-3']);
	} finally {
		app.close();
	}
});

test('an open tab moves to the new release when it changes screens', async ({ page, world, baseURL }) => {
	await world.reset();
	const app = await releases(baseURL!);
	try {
		await open(page, app.origin);
		await controlled(page);
		app.publish('release-2');
		const checked = page.waitForResponse((r) => r.url().endsWith('/_app/version.json'));
		await page.evaluate(() => window.dispatchEvent(new Event('focus')));
		await checked;
		await page.getByRole('link', { name: 'Explore' }).click();
		await expect(page).toHaveURL(/\/explore$/);
		await expect.poll(() => page.content()).toContain('release-2');
	} finally {
		app.close();
	}
});

test('a video saved to the device plays without a connection', async ({ page, context, world }) => {
	await world.signIn();
	await open(page, '/');
	await controlled(page);
	await open(page, '/downloads');
	await page
		.getByRole('listitem')
		.filter({ hasText: 'Fixture film' })
		.getByRole('button', { name: /^More about/ })
		.click();
	await page.getByRole('button', { name: 'Save to this device' }).click();
	const saved = page.getByRole('link', { name: /Fixture film.*On this device/ });
	await expect(saved).toBeVisible();
	await context.setOffline(true);
	await open(page, '/downloads');
	await saved.click();
	await expect(page).toHaveURL(/\/device\//);
	await expect
		.poll(() => page.evaluate(() => document.querySelector('video')?.currentTime ?? 0))
		.toBeGreaterThan(0.2);
	await context.setOffline(false);
	await open(page, '/downloads');
	await expect(saved).toBeVisible();
	await page.getByRole('button', { name: 'More about Fixture film' }).click();
	await page.getByRole('button', { name: 'Remove from this device' }).click();
	await expect(saved).toHaveCount(0);
});

test('a page never seen says there is no connection', async ({ page, context, world }) => {
	await world.reset();
	await open(page, '/');
	await controlled(page);
	await context.setOffline(true);
	await open(page, `/title/files/series/${NEW_SHOW}`);
	await expect(page.getByRole('alert')).toBeVisible();
	await context.setOffline(false);
});
