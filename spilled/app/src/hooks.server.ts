import { dev } from '$app/env';
import type { Handle } from '@sveltejs/kit/hooks';
import { getBackend, isBackendPath, setBackend } from '../server/backend.ts';
import { compress } from '../server/compress.ts';

if (dev) {
	// `vite dev` has no server entry of ours. Use a real server if one is named.
	const origin = process.env.SPILLED_API_ORIGIN;
	if (origin) setBackend((await import('../server/proxy.ts')).proxyTo(origin));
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
	const response = await resolve(event);
	if (response.headers.get('content-type')?.startsWith('text/html')) {
		// Pages are personal and name the current scripts: always check for a newer one.
		response.headers.set('cache-control', 'private, no-cache');
		response.headers.set('x-content-type-options', 'nosniff');
	}
	return event.isSubRequest ? response : compress(request, response);
};
