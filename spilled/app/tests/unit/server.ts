import { fixtureBackend, type FixtureOptions } from '../../fixtures/backend.ts';

/** The fixture server as a `fetch`, signed in when asked. Keeps cookies like a browser. */
export async function fakeServer(options: FixtureOptions & { login?: string } = {}) {
	const backend = fixtureBackend(options);
	let cookie = '';
	let online = true;
	const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		if (!online) throw new TypeError('Failed to fetch');
		const { signal: _, ...rest } = init ?? {};
		const request = new Request(new URL(String(input), 'http://localhost'), rest);
		if (cookie) request.headers.set('cookie', cookie);
		const response = (await backend.handle(request, '127.0.0.1'))!;
		const set = response.headers.get('set-cookie');
		if (set) cookie = set.split(';')[0]!;
		return response;
	}) as typeof globalThis.fetch;
	const post = (path: string, body: unknown = {}) =>
		fetch(path, { method: 'POST', body: JSON.stringify(body) });
	if (options.login) {
		await post('/api/login', { login: options.login, password: 'fixture-pass' });
	}
	return {
		fetch,
		post,
		get: async <T>(path: string) => (await (await fetch(path)).json()) as T,
		rule: (rule: object) => post('/api/fixture/rule', rule),
		seen: async () =>
			(await (await fetch('/api/fixture/seen')).json()) as {
				method: string;
				path: string;
				body?: unknown;
			}[],
		online: (value: boolean) => (online = value)
	};
}
