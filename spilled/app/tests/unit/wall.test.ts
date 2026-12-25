import { beforeEach, describe, expect, it } from 'vitest';
import type { LibraryItem } from '../../src/lib/api/types.ts';
import { rememberedWall, rememberWall, wallRows } from '../../src/lib/wall.ts';

const saved = (n: number): LibraryItem => ({ kind: 'movie', title: `${n}`, at: n, bannerLogo: `/b${n}`, poster: `/p${n}` });

describe('the wall behind signing in', () => {
	it('takes turns between banners and posters', () => {
		const rows = wallRows([1, 2, 3, 4].map((n) => ({ banner: `/b${n}`, poster: `/p${n}` })), 2, 4);
		expect(rows.map((row) => row.map(({ tall }) => tall))).toEqual([[false, true, false, true], [true, false, true, false]]);
		expect(new Set(rows.flat().map(({ url }) => url)).size).toBeGreaterThanOrEqual(6);
	});
	it('makes do with one kind, or with nothing', () => {
		expect(wallRows([{ poster: '/p' }], 1, 3)[0]).toEqual(Array(3).fill({ url: '/p', tall: true }));
		expect(wallRows([{ banner: '/b' }], 1, 2)[0]).toEqual(Array(2).fill({ url: '/b', tall: false }));
		expect(wallRows([], 3, 3)).toEqual([]);
	});
});

describe('the pictures of who signed in here', () => {
	beforeEach(() => localStorage.clear());
	it('come back with the whole name only', () => {
		rememberWall('Kao', [saved(1)]);
		expect(rememberedWall(' kao')).toEqual([{ banner: '/b1', poster: '/p1' }]);
		expect(rememberedWall('kao.home')).toHaveLength(1);
		for (const other of ['', 'ka', 'kaoo', 'constructor']) expect(rememberedWall(other)).toBeUndefined();
	});
	it('are of a few people, and go with an emptied library', () => {
		for (let n = 0; n < 9; n++) rememberWall(`p${n}`, [saved(n)]);
		expect(rememberedWall('p8')).toBeDefined();
		expect(rememberedWall('p0')).toBeUndefined();
		rememberWall('p8', []);
		expect(rememberedWall('p8')).toBeUndefined();
	});
});
