import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectMedia, type Context, type MediaModule, type Service } from '../../server/media.ts';

const guest: Context = { viewer: null, clientIp: '1.2.3.4' };
const member: Context = { viewer: { accountId: 'a', role: 'member' }, clientIp: '1.2.3.4' };

describe('what guests learn about the library', () => {
	function setup(session: () => Response | Promise<Response>) {
		const asked: Context[] = [];
		const core: Service = {
			async handle(request, ctx) {
				asked.push(ctx);
				return new URL(request.url).pathname === '/api/session' ? session() : null;
			},
			close: async () => {}
		};
		const module: MediaModule = {
			optionsFromEnv: () => ({}),
			createMedia: ({ guestsSeeLibrary }) => ({
				handle: async (_, { viewer }) => Response.json(viewer !== null || guestsSeeLibrary()),
				close: async () => {}
			})
		};
		const media = connectMedia(module, core);
		const sees = async (ctx: Context) =>
			(await media.handle(new Request('http://localhost/api/search'), ctx))!.json();
		return { sees, asked };
	}
	const session = (guest: boolean, library: boolean) => Response.json({ guest, capabilities: { library } });

	it('follows the owner, and changes at once', async () => {
		let library = false;
		const { sees, asked } = setup(() => session(true, library));
		expect(await sees(guest)).toBe(false);
		library = true;
		expect(await sees(guest)).toBe(true);
		library = false;
		expect(await sees(guest)).toBe(false);
		// Core is asked as a guest, never with somebody's rights.
		expect(asked.every((ctx) => ctx.viewer === null)).toBe(true);
	});

	it('is nothing on a private server, or when core has no answer', async () => {
		expect(await setup(() => session(false, true)).sees(guest)).toBe(false);
		expect(await setup(() => Response.json({})).sees(guest)).toBe(false);
		expect(await setup(() => Promise.reject(new Error('down'))).sees(guest)).toBe(false);
	});

	it('does not concern members', async () => {
		const { sees, asked } = setup(() => session(false, false));
		expect(await sees(member)).toBe(true);
		expect(asked).toHaveLength(0);
	});
});

/** The real packages, once they are next to the app and built, and the app is too. */
const app = resolve(import.meta.dirname, '../..');
const built = ['../core/dist/index.js', '../media/dist/index.js', 'build/handler.js'].every((path) =>
	existsSync(join(app, path))
);

describe.skipIf(!built)('the whole server', () => {
	const folder = mkdtempSync(join(tmpdir(), 'spilled-app-'));
	const origin = 'http://127.0.0.1:4391';
	let server: ChildProcess;
	let cookie = '';

	const call = (path: string, { as = '', method = 'GET', body }: { as?: string; method?: string; body?: object } = {}) =>
		fetch(origin + path, {
			method,
			headers: { ...(as && { cookie: as }), ...(body && { 'content-type': 'application/json' }) },
			body: body && JSON.stringify(body)
		});
	const share = async (library: boolean) => {
		const capabilities = { search: true, stream: true, library, relay: false };
		const settings = { name: 'Test', mode: 'public', capabilities };
		expect((await call('/api/admin/settings', { as: cookie, method: 'PUT', body: settings })).status).toBe(204);
	};

	beforeAll(async () => {
		mkdirSync(join(folder, 'media'));
		writeFileSync(join(folder, 'media', 'Quiet Harbour (1995).mp4'), 'not really a video');
		// Nothing of this computer's own settings, and no network.
		const env = {
			PATH: process.env.PATH,
			SystemRoot: process.env.SystemRoot,
			PORT: '4391',
			HOST: '127.0.0.1',
			SPILLED_DATA_PATH: join(folder, 'data'),
			SPILLED_MEDIA_ROOT: join(folder, 'media'),
			SPILLED_VAULT_PATH: join(folder, 'vault')
		};
		server = spawn(process.execPath, [join(app, 'server/index.ts')], { cwd: folder, env, stdio: 'inherit' });
		for (let i = 0; i < 100; i++) {
			if (await fetch(`${origin}/api/session`).then((r) => r.ok, () => false)) break;
			await new Promise((done) => setTimeout(done, 100));
		}
		const setup = { login: 'owner', password: 'fixture-pass', displayName: 'Owner' };
		cookie = (await call('/api/setup', { method: 'POST', body: setup })).headers.get('set-cookie')!.split(';')[0]!;
	}, 20_000);
	afterAll(async () => {
		server?.kill();
		await new Promise((done) => server?.once('exit', done));
		rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
	});

	it('lets a guest list and play the library only when the owner shares it', async () => {
		await share(false);
		const [file] = (await (await call('/api/library', { as: cookie })).json()) as { id: string }[];
		const [hit] = (await (await call('/api/search?q=quiet', { as: cookie })).json()) as { slug: string }[];
		const title = `/api/titles/library/movie/${hit!.slug}`;
		expect((await call(`${title}/movie/play`, { as: cookie })).status).toBe(200);
		expect((await call(`/media/${file!.id}`, { as: cookie })).status).toBe(200);

		const list = async (path: string) => (await (await call(path)).json()) as unknown[];
		for (const path of ['/api/providers', '/api/feeds', '/api/search?q=quiet']) expect(await list(path)).toEqual([]);
		for (const path of [title, `${title}/movie/play`]) {
			const answer = await call(path);
			expect([path, answer.status]).toEqual([path, 404]);
			expect(await answer.json()).toMatchObject({ code: 'not_available' });
		}
		expect((await call('/api/library')).status).toBe(401);
		expect((await call(`/media/${file!.id}`)).status).toBe(401);
		expect(await (await call('/')).text()).not.toContain('Quiet Harbour');

		await share(true);
		expect(await list('/api/search?q=quiet')).toHaveLength(1);
		expect((await call(`${title}/movie/play`)).status).toBe(200);
		expect((await call(`/media/${file!.id}`)).status).toBe(200);

		await share(false);
		expect(await list('/api/search?q=quiet')).toEqual([]);
		expect((await call(`/media/${file!.id}`)).status).toBe(401);
	});
});
