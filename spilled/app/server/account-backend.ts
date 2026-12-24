import type { Backend } from './backend.ts';

/**
 * What the account server answers, with its own contract, cookies and checks: accounts and
 * profiles, other servers (`node`), the phone remote, and the files it has downloaded.
 */
const ACCOUNT_PATH =
	/^\/(?:remote|media\/[0-9a-f]{64}(?:\/captions)?|api\/(?:session|status|login|logout|setup|library(?:\/link)?|(?:account|profiles|passkey|downloads)(?:\/.*)?|(?:admin|remote|node)\/.*))$/;
/** How long a visitor counts as signed in before we ask again, in milliseconds. */
const TRUST = 30_000;

/** Use an existing account server while provider calls use the legacy adapter. */
export function withAccounts(media: Backend, accounts: Backend): Backend {
	const known = new Map<string, { until: number; work: Promise<boolean> }>();
	/** Sources and streams are for those the account server lets in. */
	function allowed(request: Request, clientIp: string): Promise<boolean> {
		const cookie = request.headers.get('cookie') ?? '';
		const kept = known.get(cookie);
		if (kept && kept.until > Date.now()) return kept.work;
		const work = (async () => {
			const answer = await accounts.handle(new Request(new URL('/api/session', request.url), { headers: { cookie } }), clientIp);
			if (!answer?.ok) return false;
			const session = (await answer.json()) as { account?: unknown; guest?: boolean };
			return Boolean(session.account) || session.guest === true;
		})();
		if (known.size > 1000) known.clear();
		known.set(cookie, { until: Date.now() + TRUST, work });
		// Only a yes is worth remembering: a no may be a sign-in or a restart away.
		void work.then((yes) => yes || known.delete(cookie), () => known.delete(cookie));
		return work;
	}
	return {
		async handle(request, clientIp) {
			const url = new URL(request.url);
			if (!ACCOUNT_PATH.test(url.pathname)) {
				if (!url.pathname.startsWith('/health/') && !(await allowed(request, clientIp).catch(() => false))) {
					return Response.json({ error: 'Sign in to continue.', login: true }, { status: 401 });
				}
				return media.handle(request, clientIp);
			}
			// The next request must not count on a session that ends here.
			if (url.pathname === '/api/logout') known.clear();
			if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
				const origin = request.headers.get('origin');
				if (origin && origin !== url.origin) {
					return Response.json({ error: 'This request must come from the same site.' }, { status: 403 });
				}
				if (['POST', 'PUT', 'PATCH'].includes(request.method) && !url.pathname.startsWith('/api/node/') &&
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
