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

/** Filtering can hide whole pages. This many in a row that show nothing new are enough. */
const MOST_EMPTY = 5;
/** How far a list was read, by its address, so that going back finds the same place. */
const read = new Map<string, { pages: number; at: number }>();
const MOST_READ = 12;
/** As long as its pages are still at hand. After that it starts from the top. */
const REMEMBERED = 5 * 60_000;

/** A source's feed, page after page. */
export class FeedPager {
	#open: (page: number) => Query<FeedPage>;
	#key: string | undefined;
	#pages = $state.raw<Query<FeedPage>[]>([]);
	/** What showed when the list last grew, and how many pages it had. */
	#grown = { shown: 0, pages: 0 };

	constructor(first: Query<FeedPage>, open: (page: number) => Query<FeedPage>, key?: string) {
		this.#open = open;
		this.#key = key;
		const last = key ? read.get(key) : undefined;
		const before = last && Date.now() - last.at < REMEMBERED ? Math.min(last.pages, MOST_READ) : 1;
		this.#pages = [first, ...Array.from({ length: before - 1 }, (_, n) => open(n + 2))];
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
		if (this.next === null) return;
		this.#pages = [...this.#pages, this.#open(this.next)];
		if (this.#key) read.set(this.#key, { pages: this.#pages.length, at: Date.now() });
	}

	/** Whether a filter has hidden everything for so long that going on needs a click. */
	dry(shown: number): boolean {
		if (shown > this.#grown.shown) this.#grown = { shown, pages: this.count };
		return this.count - this.#grown.pages >= MOST_EMPTY;
	}
	/** After a click: some more pages without asking. */
	goOn(shown: number): void {
		this.#grown = { shown, pages: this.count };
	}
}
