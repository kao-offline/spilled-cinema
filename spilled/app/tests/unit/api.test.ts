import { describe, expect, it, vi } from 'vitest';
import { QueryCache } from '../../src/lib/api/query.svelte.ts';
import { ApiError, request } from '../../src/lib/api/request.ts';
import type * as Api from '../../src/lib/api/types.ts';
import { ENTRIES } from '../../fixtures/data.ts';
import { fakeServer } from './server.ts';

describe('request', () => {
	it("carries the server's words and hints", async () => {
		const { fetch } = await fakeServer({ mode: 'private' });
		const error = await request(fetch, '/api/feeds').catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ApiError);
		expect(error).toMatchObject({ status: 401, login: true, message: 'Sign in to continue.' });
	});

	it('tells no connection from a refusal', async () => {
		const offline = () => Promise.reject(new TypeError('Failed to fetch'));
		await expect(request(offline, '/api/feeds')).rejects.toMatchObject({ status: 0, retryable: true });
		expect(new ApiError(422, {}).retryable).toBe(false);
		expect(new ApiError(503, {}).retryable).toBe(true);
	});

	it('does not take a login page of some hotspot for an answer', async () => {
		const portal = async () => new Response('<html>Welcome</html>');
		await expect(request(portal, '/api/feeds')).rejects.toMatchObject({ status: 502 });
	});
});

describe('query cache', () => {
	const slow = () => {
		let count = 0;
		const fetch = vi.fn(async () => Response.json({ count: ++count }));
		return { fetch, cache: new QueryCache(fetch as typeof globalThis.fetch) };
	};

	it('shares one request and answers from the cache after it', async () => {
		const { fetch, cache } = slow();
		const a = cache.get('/x', { maxAge: 1000 });
		const b = cache.get('/x', { maxAge: 1000 });
		expect(a).toBe(b);
		expect(a.data).toBeUndefined();
		await a.ready;
		expect(cache.get('/x', { maxAge: 1000 }).data).toEqual({ count: 1 });
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it('shows the old answer while it asks for a new one', async () => {
		const { cache } = slow();
		const query = cache.get('/x');
		await query.ready;
		const again = cache.get('/x');
		expect(again.data).toEqual({ count: 1 });
		expect(again.loading).toBe(true);
		await vi.waitFor(() => expect(again.data).toEqual({ count: 2 }));
	});

	it('keeps what it has when a refresh fails', async () => {
		let fail = false;
		const cache = new QueryCache(async () => {
			if (fail) throw new TypeError('offline');
			return Response.json([1]);
		});
		const query = cache.get('/x');
		await query.ready;
		fail = true;
		await cache.refresh(query);
		expect(query.data).toEqual([1]);
		expect(query.error?.status).toBe(0);
	});

	it('drops answers that arrive after someone else signed in', async () => {
		let answer!: (r: Response) => void;
		const cache = new QueryCache(() => new Promise((resolve) => (answer = resolve)));
		const query = cache.get('/x');
		await cache.clear();
		answer(Response.json('secret'));
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(query.data).toBeUndefined();
	});

	it('reports that signing in is needed', async () => {
		const { fetch } = await fakeServer({ mode: 'private' });
		const cache = new QueryCache(fetch);
		const asked = vi.fn();
		cache.onunauthorized = asked;
		await cache.get('/api/feeds').ready;
		expect(asked).toHaveBeenCalledOnce();
	});
});

/** The fixtures stand in for the real server, so their shapes have to be the real ones. */
describe('fixtures', () => {
	it('answer like the server', async () => {
		const { get } = await fakeServer({ login: 'owner' });
		const { provider, kind, slug } = ENTRIES[0]!;
		const base = `/api/titles/${provider}/${kind}/${slug}`;
		const title = await get<Api.Title>(base);
		expect(title.seasons[0]!.episodes[0]).toMatchObject({ code: 's01e01', number: 1 });
		const play = await get<Api.Play>(`${base}/s01e01/play?lang=en-sub&skip=alpha`);
		expect(play).toMatchObject({ kind: 'hls', host: 'beta', language: { id: 'en-sub' } });
		const { players } = await get<{ players: Api.SourcePlayer[] }>(`${base}/s01e01/players`);
		expect(players.map((p) => p.id)).toContain(play.id);
		const session = await get<Api.Session>('/api/session');
		expect(session).toMatchObject({ setup: false, guest: false, account: { role: 'owner' } });
		expect(session.account).not.toHaveProperty('password');
	});

	it('refuses to play when every host is skipped', async () => {
		const { fetch } = await fakeServer();
		const { provider, kind, slug } = ENTRIES[0]!;
		const path = `/api/titles/${provider}/${kind}/${slug}/s01e01/play?skip=alpha,beta`;
		expect((await fetch(path)).status).toBe(502);
	});
});
