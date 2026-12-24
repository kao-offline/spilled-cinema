import type { Session } from '../api/types.ts';

/** Pages that work without a session. */
const OPEN = ['/login', '/setup', '/support'];

/** Only our own paths: `next` comes from the address bar. */
export function safeNext(next: string | null | undefined): string {
	if (!next?.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
	return OPEN.some((path) => next === path || next.startsWith(`${path}?`)) ? '/' : next;
}

/** Where to go instead of the asked page, or `undefined` to show it. */
export function gate(session: Session | undefined, url: URL): string | undefined {
	if (!session) return undefined;
	const path = url.pathname;
	if (session.setup) return path === '/setup' ? undefined : '/setup';
	if (path === '/setup') return '/';
	if (session.account || session.guest || OPEN.includes(path)) return undefined;
	const next = path + url.search;
	return next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`;
}
