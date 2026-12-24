import { describe, expect, it } from 'vitest';
import { matchesKind } from '../../src/lib/feed.svelte.ts';

describe('source type filters', () => {
	it('keeps all kinds by default and matches films or series explicitly', () => {
		expect(matchesKind({ kind: 'movie' }, 'all')).toBe(true);
		expect(matchesKind({ kind: 'movie' }, 'movie')).toBe(true);
		expect(matchesKind({ kind: 'movie' }, 'series')).toBe(false);
		expect(matchesKind({ kind: 'series' }, 'series')).toBe(true);
	});
});
