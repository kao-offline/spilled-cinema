import type { Backend } from './backend.ts';

/** Account APIs keep their existing contract, cookies and authorization checks. */
const ACCOUNT_PATH = /^\/api\/(?:session|status|login|logout|setup|account(?:\/[^?]*)?|profiles(?:\/[^?]*)?|passkey(?:\/[^?]*)?|admin\/[^?]*|remote\/[^?]*)$/;

/** Use an existing account server while provider calls use the legacy adapter. */
export function withAccounts(media: Backend, accounts: Backend): Backend {
	return {
		async handle(request, clientIp) {
			const url = new URL(request.url);
			if (!ACCOUNT_PATH.test(url.pathname)) return media.handle(request, clientIp);
			if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
				const origin = request.headers.get('origin');
				if (origin && origin !== url.origin) {
					return Response.json({ error: 'This request must come from the same site.' }, { status: 403 });
				}
				if (['POST', 'PUT', 'PATCH'].includes(request.method) &&
					!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
					return Response.json({ error: 'Send this request as JSON.' }, { status: 415 });
				}
			}
			return accounts.handle(request, clientIp);
		},
		wall: media.wall?.bind(media),
		async close() {
			await Promise.all([media.close?.(), accounts.close?.()]);
		}
	};
}
