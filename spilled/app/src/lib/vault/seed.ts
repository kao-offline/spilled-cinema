import type { LibraryItem, ProfileState, Progress } from '../api/types.ts';
import { topTitle, upNext, type VaultSeed } from './vault.svelte.ts';

const SEED_ITEMS = 12;

/** The part of the vault Home shows first. The whole one can be hundreds of kilobytes. */
export function vaultSeed(state: ProfileState): VaultSeed {
	const top = topTitle(state.list);
	const list = state.list.slice(0, SEED_ITEMS);
	if (top && !list.includes(top)) list.push(top);
	const mine = (p: Progress) => p.kind === top?.kind && p.provider === top.provider && p.slug === top.slug;
	return {
		upNext: upNext(state.progress, state.list),
		list: list.map((item): LibraryItem => {
			const { seasons, ...rest } = item;
			if (item !== top || !seasons) return rest;
			// What its button needs, without the names of a few hundred episodes.
			return {
				...rest,
				seasons: seasons.map(({ number, episodes }) => ({
					number,
					episodes: episodes.map(({ title: _, ...episode }) => episode)
				}))
			};
		}),
		progress: Object.fromEntries(Object.entries(state.progress).filter(([, p]) => mine(p)))
	};
}
