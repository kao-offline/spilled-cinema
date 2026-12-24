import { describe, expect, it } from 'vitest';
import type { FeedPage, Query } from '../../src/lib/api/index.ts';
import { FeedPager, matchesKind } from '../../src/lib/feed.svelte.ts';

describe('source type filters', () => {
	it('keeps all kinds by default and matches films or series explicitly', () => {
		expect(matchesKind({ kind: 'movie' }, 'all')).toBe(true);
		expect(matchesKind({ kind: 'movie' }, 'movie')).toBe(true);
		expect(matchesKind({ kind: 'movie' }, 'series')).toBe(false);
		expect(matchesKind({ kind: 'series' }, 'series')).toBe(true);
	});
});

describe('a feed without end', () => {
	const page = (n: number, next: number | null) =>
		({ data: { items: [{ provider: 'a', kind: 'series', slug: `s${n}`, title: `${n}` }], next }, loading: false }) as unknown as Query<FeedPage>;

	it('goes on page by page, and is as long as before when someone comes back', () => {
		const open = (n: number) => page(n, n < 4 ? n + 1 : null);
		const pager = new FeedPager(open(1), open, 'a/new');
		pager.more();
		pager.more();
		expect(pager.items).toHaveLength(3);
		expect(new FeedPager(open(1), open, 'a/new').items).toHaveLength(3);
		expect(new FeedPager(open(1), open, 'a/other').items).toHaveLength(1);
		pager.more();
		pager.more();
		expect(pager.next).toBeNull();
		expect(pager.count).toBe(4);
	});

	it('stops asking once a filter has hidden five pages in a row', () => {
		const open = (n: number) => page(n, n + 1);
		const pager = new FeedPager(open(1), open);
		expect(pager.dry(1)).toBe(false);
		for (let n = 0; n < 4; n++) pager.more();
		expect(pager.dry(1)).toBe(false);
		pager.more();
		expect(pager.dry(1)).toBe(true);
		pager.goOn(1);
		expect(pager.dry(1)).toBe(false);
	});
});
