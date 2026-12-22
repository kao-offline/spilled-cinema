import { browser } from '$app/env';
import type { Query } from './query.svelte.ts';

/**
 * How long the server holds a page back for data it doesn't have yet. Past this the
 * page goes out without it, and the browser asks for the rest itself.
 */
const SERVER_BUDGET = 300;

let hydrated = false;

/** Called once the first page is live. From then on nothing waits. */
export function markHydrated(): void {
	hydrated = true;
}

/** Whether we are past the first page, moving from screen to screen. */
export const isHydrated = () => hydrated;

/**
 * The answers the server put into this page. Read before anything loads, because
 * SvelteKit takes each one out of the page when it is first asked for.
 */
const inlined = new Set(
	browser
		? [...document.querySelectorAll<HTMLElement>('script[data-sveltekit-fetched]')].map(
				(script) => script.dataset.url
			)
		: []
);

/** Whether the server put its answer for `path` into the page we are taking over. */
export const cameWithPage = (path: string) => !hydrated && inlined.has(path);

/**
 * Decides whether a `load` waits for its data.
 *
 * - On the server: briefly, so the first paint has content.
 * - While taking over a server-rendered page: only for answers that came with the
 *   page, so what the browser renders is what is already on screen.
 * - After that: never. The screen changes at once and fills in as data arrives.
 */
export async function settle(
	queries: Query<unknown>[],
	{ budget = SERVER_BUDGET }: { budget?: number } = {}
): Promise<void> {
	if (!browser) {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<void>((resolve) => (timer = setTimeout(resolve, budget)));
		await Promise.race([Promise.all(queries.map((q) => q.ready)), timeout]);
		clearTimeout(timer);
		return;
	}
	if (hydrated) return;
	await Promise.all(queries.filter((q) => cameWithPage(q.path)).map((q) => q.ready));
}
