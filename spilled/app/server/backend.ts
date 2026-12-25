/** A title on the wall: its wide picture and its poster, with its name on them. */
export type WallTitle = { banner?: string | null | undefined; poster?: string | null | undefined };

/** Answers API requests, or says they are not for it with `null`. */
export type Backend = {
	handle(request: Request, clientIp: string): Promise<Response | null>;
	/** Pictures of popular titles, for people who haven't signed in. */
	wall?(): Promise<WallTitle[]>;
	close?(): Promise<void>;
};

/** The pictures of an answer of `/api/discover`: each once, and enough for a wall. */
export async function wallOf(answer: Response | null | undefined): Promise<WallTitle[]> {
	if (!answer?.ok) return [];
	const { rails = [] } = (await answer.json()) as { rails?: { items: (WallTitle & { backdrop?: string | null })[] }[] };
	// Taking turns between the rows, so one kind doesn't fill the wall.
	const longest = Math.max(0, ...rails.map((rail) => rail.items.length));
	const pictures = Array.from({ length: longest }, (_, n) => rails.map((rail) => rail.items[n])).flat();
	const titles = pictures.flatMap((item) => {
		const banner = item?.banner ?? item?.backdrop;
		return banner || item?.poster ? [{ banner, poster: item?.poster }] : [];
	});
	return [...new Map(titles.map((title) => [title.banner ?? title.poster, title])).values()].slice(0, 42);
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
