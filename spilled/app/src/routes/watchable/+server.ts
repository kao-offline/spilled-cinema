import type { FeedPage, Provider, Title } from '#lib/api/types.ts';
import type { Watchable } from '#lib/watchable.ts';
import type { RequestHandler } from './$types';

/** What TMDB says about a title hardly ever changes. */
const FRESH_FOR = 30 * 60_000;
/** Asked again sooner when TMDB hadn't answered. */
const UNKNOWN_FOR = 30_000;
const MOST = 1000;
const AT_ONCE = 8;

/** By address, for every visitor: only titles in the lists a visitor may see are looked up here. */
const known = new Map<string, { until: number; title: Watchable }>();

/**
 * Everything that can be played here, the newest first, so that screens can leave out what
 * can't. `null` when this server has sources that don't tell.
 */
export const GET: RequestHandler = async ({ fetch }) => {
	const providers = await fetch('/api/providers');
	if (!providers.ok) return providers;
	const sources = (await providers.json()) as Provider[];
	const answer = (list: Watchable[] | null) => Response.json(list, { headers: { 'cache-control': 'private, no-cache' } });
	if (sources.some((source) => source.playable === undefined)) return answer(null);

	const items: FeedPage['items'] = [];
	for (const { id, playable } of sources) {
		for (let page: number | null = playable ? 1 : null; page && items.length < MOST; ) {
			const response = await fetch(`/api/feeds/${encodeURIComponent(id)}/recent?page=${page}`);
			if (!response.ok) return response;
			const next = (await response.json()) as FeedPage;
			items.push(...next.items);
			page = next.next;
		}
	}

	const list: Watchable[] = Array(items.length);
	const queue = items.entries();
	const work = async () => {
		for (const [n, { provider, kind, slug, title, image, note }] of queue) {
			const path = `/api/titles/${encodeURIComponent(provider)}/${kind}/${encodeURIComponent(slug)}`;
			const kept = known.get(path);
			if (kept && kept.until > Date.now()) {
				list[n] = kept.title;
				continue;
			}
			const response = await fetch(path).catch(() => undefined);
			const meta = response?.ok ? ((await response.json()) as Title).meta : undefined;
			list[n] = {
				provider,
				kind,
				slug,
				title,
				tmdbId: meta?.tmdbId,
				year: note ?? meta?.year ?? undefined,
				poster: meta?.poster ?? image ?? undefined,
				backdrop: meta?.backdrop ?? undefined,
				genres: meta?.genres ?? []
			};
			known.set(path, { until: Date.now() + (meta ? FRESH_FOR : UNKNOWN_FOR), title: list[n] });
		}
	};
	await Promise.all(Array.from({ length: AT_ONCE }, work));
	return answer(list);
};
