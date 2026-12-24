import { untrack } from 'svelte';
import { reads, type Kind } from '../api/index.ts';
import type { ItemRef } from './ops.ts';
import type { Vault } from './vault.svelte.ts';

/** Asked at the same time, so nothing else waits. */
const AT_ONCE = 2;
const asked = new Set<string>();

/**
 * Titles saved from a source that had no pictures get their banner, logo and backdrop. Each is
 * asked for once a visit. Browser only.
 */
export function fillIn(vault: Vault, titles: readonly ItemRef[]): void {
	untrack(() => {
		const waiting = titles
			.map((ref) => vault.find(ref))
			.filter((item) => item && item.provider && item.slug && !(item.tmdbId && item.backdrop && item.logo))
			.filter((item) => {
				const key = `${item!.provider}:${item!.kind}:${item!.slug}`;
				return !asked.has(key) && asked.add(key);
			})
			.values();
		const next = async () => {
			for (const item of waiting) {
				const { provider, kind, slug } = item!;
				const title = reads().title({ provider: provider!, kind: kind as Kind, slug: slug! });
				await title.ready;
				if (title.data?.meta) vault.enrich(title.data);
			}
		};
		for (let n = 0; n < AT_ONCE; n++) void next();
	});
}
