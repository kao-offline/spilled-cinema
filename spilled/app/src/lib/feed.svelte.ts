import type { FeedItem, FeedPage, Query } from './api/index.ts';

export const KIND_FILTERS = [
	{ id: 'all', title: 'All' },
	{ id: 'movie', title: 'Films' },
	{ id: 'series', title: 'Series' }
] as const;
export type KindFilter = (typeof KIND_FILTERS)[number]['id'];

export const AUDIO_FILTERS = [
	{ id: 'all', title: 'All' },
	{ id: 'subtitles', title: 'Subtitles' },
	{ id: 'dubbing', title: 'Dubbing' }
] as const;
export const ANIME_FILTERS = [
	{ id: 'all', title: 'All' },
	{ id: 'anime', title: 'Anime' },
	{ id: 'no-anime', title: 'No anime' }
] as const;
export type AudioFilter = (typeof AUDIO_FILTERS)[number]['id'];
export type AnimeFilter = (typeof ANIME_FILTERS)[number]['id'];

export const matchesKind = (item: Pick<FeedItem, 'kind'>, kind: KindFilter) =>
	kind === 'all' || item.kind === kind;

export const matches = (
	item: FeedItem,
	audio: AudioFilter,
	anime: AnimeFilter,
	kind: KindFilter = 'all'
) =>
	matchesKind(item, kind) &&
	(audio === 'all' || Boolean(item.audio?.includes(audio))) &&
	(anime === 'all' || Boolean(item.anime) === (anime === 'anime'));

/** Filtering can leave a page nearly empty. Fetch on, but not without end. */
const MIN_SHOWN = 12;
const MAX_AUTO_PAGES = 4;

/** A source's feed, page after page. */
export class FeedPager {
	#open: (page: number) => Query<FeedPage>;
	#pages = $state.raw<Query<FeedPage>[]>([]);

	constructor(first: Query<FeedPage>, open: (page: number) => Query<FeedPage>) {
		this.#open = open;
		this.#pages = [first];
	}

	/** Pages shift while someone reads, so the same item can come twice. */
	readonly items = $derived.by(() => {
		const seen = new Map<string, FeedItem>();
		for (const page of this.#pages) {
			for (const item of page.data?.items ?? []) {
				const id = `${item.kind}:${item.slug}:${item.code ?? ''}`;
				if (!seen.has(id)) seen.set(id, item);
			}
		}
		return [...seen.values()];
	});
	readonly last = $derived(this.#pages.at(-1)!);
	readonly next = $derived(this.last.data?.next ?? null);
	readonly loading = $derived(this.last.loading && this.last.data === undefined);
	readonly count = $derived(this.#pages.length);

	more(): void {
		if (this.next !== null) this.#pages = [...this.#pages, this.#open(this.next)];
	}

	/** Whether a filter hides so much that the next page should come by itself. */
	wantsMore(shown: number): boolean {
		return shown < MIN_SHOWN && this.next !== null && this.count < MAX_AUTO_PAGES;
	}
}
