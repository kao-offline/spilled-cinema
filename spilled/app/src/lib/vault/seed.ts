import type { LibraryItem, ProfileState } from '../api/types.ts';
import { upNext, type VaultSeed } from './vault.svelte.ts';

const SEED_ITEMS = 12;

/** The part of the vault Home shows first. The whole one can be hundreds of kilobytes. */
export function vaultSeed(state: ProfileState): VaultSeed {
	return {
		upNext: upNext(state.progress, state.list),
		list: state.list.slice(0, SEED_ITEMS).map(({ seasons: _, ...item }): LibraryItem => item)
	};
}
