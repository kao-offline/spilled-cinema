/** Answers API requests, or says they are not for it with `null`. */
export type Backend = {
	handle(request: Request, clientIp: string): Promise<Response | null>;
	/** Wide pictures of popular titles, for people who haven't signed in. */
	wall?(): Promise<string[]>;
	close?(): Promise<void>;
};

/** The pictures of an answer of `/api/discover`: each once, and enough for a wall. */
export async function wallOf(answer: Response | null | undefined): Promise<string[]> {
	if (!answer?.ok) return [];
	const { rails = [] } = (await answer.json()) as { rails?: { items: { backdrop?: string | null }[] }[] };
	// Taking turns between the rows, so one kind doesn't fill the wall.
	const longest = Math.max(0, ...rails.map((rail) => rail.items.length));
	const pictures = Array.from({ length: longest }, (_, n) => rails.map((rail) => rail.items[n]?.backdrop)).flat();
	return [...new Set(pictures.filter((url) => typeof url === 'string'))].slice(0, 18);
}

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
