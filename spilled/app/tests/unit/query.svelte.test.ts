import { flushSync } from 'svelte';
import { expect, test } from 'vitest';
import { QueryCache } from '../../src/lib/api/query.svelte.ts';

test('a derived value may read a cached answer that has to be refreshed', async () => {
	let answer = 1;
	const cache = new QueryCache(async () => Response.json(answer++));
	await cache.get<number>('/x').ready;
	let shown = $state(false);
	const seen: (boolean | undefined)[] = [];
	const stop = $effect.root(() => {
		// Already on screen elsewhere, so its state has a reader.
		const query = cache.get<number>('/x', { maxAge: 60_000 });
		$effect(() => void seen.push(query.loading));
		const read = $derived(shown ? cache.get<number>('/x') : undefined);
		$effect(() => void read?.data);
	});
	flushSync();
	shown = true;
	flushSync();
	await expect.poll(() => cache.peek('/x')).toBe(2);
	await expect.poll(() => seen).toEqual([false, true, false]);
	stop();
});
