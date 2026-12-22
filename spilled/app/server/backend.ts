/** Answers API requests, or says they are not for it with `null`. */
export type Backend = {
	handle(request: Request, clientIp: string): Promise<Response | null>;
	close?(): Promise<void>;
};

const KEY = Symbol.for('spilled.backend');
type Holder = { [KEY]?: Backend };

/**
 * The page renderer is bundled apart from the server that starts it. A global symbol is
 * the one place both can see.
 */
export const setBackend = (backend: Backend | undefined) =>
	void ((globalThis as Holder)[KEY] = backend);
export const getBackend = () => (globalThis as Holder)[KEY];

/** Paths that belong to the media and core packages. Everything else is a page. */
export const isBackendPath = (path: string) =>
	path.startsWith('/api/') ||
	path.startsWith('/media/') ||
	path.startsWith('/health/') ||
	path === '/remote';
