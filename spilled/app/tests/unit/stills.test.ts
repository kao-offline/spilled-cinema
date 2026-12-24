import { describe, expect, it } from 'vitest';
import type { Title } from '../../src/lib/api/types.ts';
import { placesOf, stillIn } from '../../src/lib/stills.svelte.ts';

const title = {
	seasons: [
		{ number: 1, episodes: [{ code: 's01e01', number: 1, still: '/one.jpg' }, { code: 's01e02', number: 2, still: null }] },
		{ number: 2, episodes: [{ code: 's02e01', number: 1, still: '/three.jpg' }] }
	]
} as unknown as Title;

describe('the picture of an episode', () => {
	it('is found by its code, or by its label when the source names it differently', () => {
		expect(stillIn(title, { code: 's02e01' })).toBe('/three.jpg');
		expect(stillIn(title, { code: '58213', label: 'S2 E1' })).toBe('/three.jpg');
	});

	it('is never that of another episode', () => {
		expect(stillIn(title, { code: 's01e02', label: 'S1 E2' })).toBeUndefined();
		expect(stillIn(title, { code: '58213' })).toBeUndefined();
		expect(stillIn(undefined, { code: 's01e01' })).toBeUndefined();
	});

	it('is looked for at the source first, then at TMDB, and never for a film', () => {
		const show = { provider: 'files', kind: 'series', slug: 'a', tmdbId: 7, code: 's01e01' } as const;
		expect(placesOf(show)).toEqual([
			{ provider: 'files', kind: 'series', slug: 'a' },
			{ provider: 'tmdb', kind: 'series', slug: '7' }
		]);
		expect(placesOf({ ...show, provider: 'tmdb', slug: '7' })).toHaveLength(1);
		expect(placesOf({ ...show, kind: 'movie' })).toEqual([]);
	});
});
