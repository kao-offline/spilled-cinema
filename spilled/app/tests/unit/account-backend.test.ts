import { describe, expect, it, vi } from 'vitest';
import { withAccounts } from '../../server/account-backend.ts';
import type { Backend } from '../../server/backend.ts';
import { proxyTo } from '../../server/proxy.ts';

const account = { id: 'member-1', login: 'member.example', displayName: 'Member', role: 'member', disabled: false, hasPassword: true, createdAt: 0 };
const cookie = 'session=member; Path=/; HttpOnly; SameSite=Lax';
const login = (extra: RequestInit = {}) => new Request('http://web.example/api/login', {
	method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://web.example' },
	body: JSON.stringify({ login: account.login, password: 'fixture-pass' }), ...extra
});

function fixture() {
	const mediaHandle = vi.fn(async () => Response.json({ guest: true, legacy: true }));
	const media: Backend = { handle: mediaHandle };
	const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
		const request = new Request(String(input), init);
		const path = new URL(request.url).pathname;
		const signedIn = request.headers.get('cookie')?.includes('session=member');
		if (path === '/api/login') {
			const data = await request.json();
			return data.login === account.login && data.password === 'fixture-pass'
				? Response.json(account, { headers: { 'set-cookie': cookie } })
				: Response.json({ error: 'Invalid username or password.' }, { status: 401 });
		}
		if (path === '/api/logout') return Response.json({ ok: true }, { headers: { 'set-cookie': 'session=; Path=/; Max-Age=0; HttpOnly' } });
		if (path === '/api/session') return Response.json({ account: signedIn ? account : null, mode: 'private', guest: false, setup: false });
		if (!signedIn) return Response.json({ error: 'Sign in.' }, { status: 401 });
		if (path === '/api/profiles') return Response.json([{ id: 'profile-1', name: 'Member', color: 'blue' }]);
		return Response.json({ ok: true });
	});
	const accounts = proxyTo('http://accounts.example', fetcher);
	return { backend: withAccounts(media, accounts), mediaHandle, fetcher, media, accounts };
}

describe('existing account backend with legacy providers', () => {
	it('signs in through the account API and keeps its HTTP-only session cookie', async () => {
		const { backend, fetcher, mediaHandle } = fixture();
		const response = await backend.handle(login(), '192.0.2.1');
		expect(response?.status).toBe(200);
		expect(await response?.json()).toEqual(account);
		expect(response?.headers.get('set-cookie')).toBe(cookie);
		expect(String(fetcher.mock.calls[0]?.[0])).toBe('http://accounts.example/api/login');
		const headers = new Headers(fetcher.mock.calls[0]?.[1]?.headers);
		expect(headers.get('x-forwarded-host')).toBe('web.example');
		expect(headers.get('x-forwarded-for')).toBe('192.0.2.1');
		expect(mediaHandle).not.toHaveBeenCalled();
	});

	it('restores the account from its cookie and never shares it with another visitor', async () => {
		const { backend, media, accounts } = fixture();
		const signedIn = new Request('http://web.example/api/session', { headers: { cookie: 'session=member' } });
		const restored = await withAccounts(media, accounts).handle(signedIn, '192.0.2.1');
		expect((await restored?.json()).account).toEqual(account);
		const guest = await backend.handle(new Request('http://web.example/api/session'), '192.0.2.2');
		expect(await guest?.json()).toMatchObject({ account: null, guest: false });
	});

	it('uses the account API for profiles and preserves authentication failures', async () => {
		const { backend, mediaHandle } = fixture();
		const path = 'http://web.example/api/profiles';
		const guest = await backend.handle(new Request(path), '192.0.2.1');
		expect(guest?.status).toBe(401);
		const profiles = await backend.handle(new Request(path, { headers: { cookie: 'session=member' } }), '192.0.2.1');
		expect(await profiles?.json()).toMatchObject([{ id: 'profile-1' }]);
		expect(mediaHandle).not.toHaveBeenCalled();
	});

	it('keeps bad credentials rejected and forwards logout cookie removal', async () => {
		const { backend } = fixture();
		const denied = await backend.handle(login({ body: JSON.stringify({ login: account.login, password: 'wrong' }) }), '192.0.2.1');
		expect(denied?.status).toBe(401);
		expect(denied?.headers.has('set-cookie')).toBe(false);
		const response = await backend.handle(new Request('http://web.example/api/logout', {
			method: 'POST', headers: { 'content-type': 'application/json', cookie: 'session=member' }, body: '{}'
		}), '192.0.2.1');
		expect(response?.headers.get('set-cookie')).toContain('Max-Age=0');
	});

	it('rejects cross-site and form account changes before forwarding them', async () => {
		const { backend, fetcher } = fixture();
		const crossSite = await backend.handle(login({ headers: { origin: 'http://other.example', 'content-type': 'application/json' } }), '192.0.2.1');
		expect(crossSite?.status).toBe(403);
		const form = await backend.handle(login({ headers: { 'content-type': 'text/plain' } }), '192.0.2.1');
		expect(form?.status).toBe(415);
		expect(fetcher).not.toHaveBeenCalled();
	});

	it('keeps provider and stream requests on the legacy backend', async () => {
		const { backend, mediaHandle, fetcher } = fixture();
		for (const path of ['/api/providers', '/api/search?q=example', '/api/titles/source/movie/example', '/api/download-full/browser-file?url=example']) {
			const request = new Request('http://web.example' + path, { headers: { cookie: 'session=member' } });
			await backend.handle(request, '192.0.2.1');
			expect(mediaHandle).toHaveBeenLastCalledWith(request, '192.0.2.1');
		}
		// Asked once who this is, not with every picture.
		expect(fetcher).toHaveBeenCalledTimes(1);
	});

	it('gives sources and streams of a private server to nobody who is not signed in', async () => {
		const { backend, mediaHandle } = fixture();
		const get = async (path: string, cookie = '') =>
			(await backend.handle(new Request(`http://web.example${path}`, { headers: { cookie } }), '192.0.2.1'))?.status;
		for (const path of ['/api/feeds', '/api/search?q=x', '/api/image?url=x', '/api/download-full/browser-file?url=x', '/api/subtitle-proxy?url=x', '/media/abc', '/api/new-one']) {
			expect(await get(path), path).toBe(401);
		}
		expect(mediaHandle).not.toHaveBeenCalled();
		expect(await get('/health/live')).toBe(200);
		expect(await get('/api/feeds', 'session=member')).toBe(200);
		expect(await get('/api/feeds')).toBe(401);
	});

	it('leaves other servers, downloads and files to the account server', async () => {
		const { backend, fetcher, mediaHandle } = fixture();
		for (const path of ['/api/node/info', '/api/downloads', '/api/downloads/1', '/api/library', `/media/${'a1'.repeat(32)}`, '/remote']) {
			await backend.handle(new Request(`http://web.example${path}`, { headers: { cookie: 'session=member' } }), '192.0.2.1');
			expect(String(fetcher.mock.calls.at(-1)?.[0])).toBe(`http://accounts.example${path}`);
		}
		expect(mediaHandle).not.toHaveBeenCalled();
	});

	it('sends the owner\'s pages and the phone remote to the account server', async () => {
		const { backend, fetcher, mediaHandle } = fixture();
		for (const path of ['/api/admin/accounts', '/api/admin/settings', '/api/remote/events?token=x']) {
			await backend.handle(new Request(`http://web.example${path}`, { headers: { cookie: 'session=member' } }), '192.0.2.1');
			expect(String(fetcher.mock.calls.at(-1)?.[0])).toBe(`http://accounts.example${path}`);
		}
		expect(mediaHandle).not.toHaveBeenCalled();
	});
});
