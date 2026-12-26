import { describe, expect, it } from 'vitest';
import type { LibraryItem } from '../../src/lib/api/types.ts';
import { itemStill } from '../../src/lib/ui/cards.ts';

const item = (artwork: Partial<LibraryItem>): LibraryItem => ({
	kind: 'series',
	slug: 'example',
	title: 'Example',
	at: 0,
	...artwork
});

describe('library still cards', () => {
	it('prefers the banner with the title integrated', () => {
		expect(itemStill(item({ bannerLogo: '/banner.jpg', backdrop: '/backdrop.jpg' })).image).toBe(
			'/banner.jpg'
		);
	});

	it('falls back to the backdrop and then the poster', () => {
		expect(itemStill(item({ backdrop: '/backdrop.jpg', poster: '/poster.jpg' })).image).toBe(
			'/backdrop.jpg'
		);
		expect(itemStill(item({ poster: '/poster.jpg' })).image).toBe('/poster.jpg');
	});
});
