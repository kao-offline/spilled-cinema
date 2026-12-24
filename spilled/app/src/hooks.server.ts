import { dev } from '$app/env';
import type { Handle } from '@sveltejs/kit/hooks';
import { wantsTv } from '#lib/design/size.ts';
import { getBackend, isBackendPath, setBackend } from '../server/backend.ts';
import { withAccounts } from '../server/account-backend.ts';
import { compress } from '../server/compress.ts';

if (dev) {
	// `vite dev` has no server entry of ours. Use a real server if one is named.
	const legacyOrigin = process.env.SPILLED_LEGACY_API_ORIGIN;
	const origin = process.env.SPILLED_API_ORIGIN;
	if (legacyOrigin) {
		let backend = (await import('../server/legacy-backend.ts')).legacyBackend(legacyOrigin);
		if (process.env.SPILLED_ACCOUNT_API_ORIGIN) {
			backend = withAccounts(backend, (await import('../server/proxy.ts')).proxyTo(process.env.SPILLED_ACCOUNT_API_ORIGIN));
		}
		setBackend(backend);
	}
	else if (origin) setBackend((await import('../server/proxy.ts')).proxyTo(origin));
	else setBackend((await import('../fixtures/backend.ts')).fixtureBackend());
}

/**
 * Requests for the API that pages make while rendering, and all of them when `spilled/core`
 * doesn't run in this process.
 */
export const handle: Handle = async ({ event, resolve }) => {
	const { request } = event;
	if (isBackendPath(event.url.pathname)) {
		const answer =
			(await getBackend()?.handle(request, event.getClientAddress())) ??
			Response.json({ error: 'Not found.' }, { status: 404 });
		return event.isSubRequest ? answer : compress(request, answer);
	}
	const tv = wantsTv(request.headers.get('cookie') ?? '', request.headers.get('user-agent') ?? '');
	const response = await resolve(event, {
		transformPageChunk: ({ html }) => html.replace('data-size=""', tv ? 'data-size="tv"' : ''),
		// The font is part of the first paint. Its Czech letters load when a page has some.
		preload: ({ type, path }) =>
			type === 'js' || type === 'css' || (type === 'font' && !path.includes('latin-ext'))
	});
	if (response.headers.get('content-type')?.startsWith('text/html')) {
		// Pages are personal and name the current scripts: always check for a newer one.
		response.headers.set('cache-control', 'private, no-cache');
		response.headers.set('x-content-type-options', 'nosniff');
	}
	return event.isSubRequest ? response : compress(request, response);
};
