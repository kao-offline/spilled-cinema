import { expect, it } from 'vitest';
import type { Play } from '../../src/lib/api/types.ts';
import { pageAddress, pageProgress } from '../../src/lib/player/page.ts';

it('starts a page where it was left, if it can', () => {
	const play = { stream: 'https://player.example/movie/1?sub=', resume: 'progress' } as Play;
	expect(pageAddress(play, 61.8)).toBe('https://player.example/movie/1?sub=&progress=61');
	expect(pageAddress(play, 0)).toBe('https://player.example/movie/1?sub=');
	expect(pageAddress({ stream: 'https://other.example/1' } as Play, 60)).toBe('https://other.example/1');
});
it('understands where a page says it is', () => {
	expect(pageProgress('{"id":"1","timestamp":40.6,"duration":7342}')).toEqual({ time: 40.6, duration: 7342 });
	expect(pageProgress({ type: 'PLAYER_EVENT', data: { event: 'timeupdate', currentTime: 7, duration: 90 } })).toEqual({ time: 7, duration: 90 });
	for (const other of ['hello', null, 3, { type: 'PLAYER_UI' }, { type: 'MEDIA_DATA', data: {} }, { timestamp: 3, duration: 0 }]) {
		expect(pageProgress(other)).toBeUndefined();
	}
});
