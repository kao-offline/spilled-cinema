import { wallOf, type Backend } from './backend.ts';

/** Headers that belong to one connection and must not be passed on. */
const HOP = [
	'connection',
	'keep-alive',
	'proxy-authenticate',
	'proxy-authorization',
	'te',
	'trailer',
	'transfer-encoding',
	'upgrade'
];

/**
 * Uses a server that already runs somewhere, such as a local Rust build. For developing
 * the app against the real thing.
 */
export function proxyTo(origin: string, fetcher: typeof globalThis.fetch = globalThis.fetch): Backend {
	const base = new URL(origin);
	return {
		wall: async () => wallOf(await fetcher(new URL('/api/discover', base))),
		async handle(request, clientIp) {
			const from = new URL(request.url);
			const url = new URL(from.pathname + from.search, base);
			const headers = new Headers(request.headers);
			for (const name of HOP) headers.delete(name);
			headers.delete('host');
			headers.delete('origin');
			// `fetch` unpacks what it gets, so ask for it plain.
			headers.set('accept-encoding', 'identity');
			headers.set('x-forwarded-host', from.host);
			headers.set('x-forwarded-proto', from.protocol.slice(0, -1));
			headers.set('x-forwarded-for', clientIp);
			try {
				const response = await fetcher(url, {
					method: request.method,
					headers,
					body: request.body,
					redirect: 'manual',
					signal: request.signal,
					...(request.body ? { duplex: 'half' } : {})
				} as RequestInit);
				const answer = new Headers(response.headers);
				for (const name of HOP) answer.delete(name);
				return new Response(response.body, { status: response.status, headers: answer });
			} catch (cause) {
				if (request.signal.aborted) throw cause;
				return Response.json({ error: "The media server can't be reached." }, { status: 502 });
			}
		}
	};
}
