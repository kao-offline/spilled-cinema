import { prune } from '../api/format.ts';
import type { LibraryItem, Progress } from '../api/types.ts';

/** What identifies a title in the vault. */
export type ItemRef = {
	provider?: string | null;
	kind: string;
	slug?: string | null;
	tmdbId?: number | null;
};

/** One change to the vault list. Ops are replayed over whatever the server has. */
export type ListOp =
	| { type: 'add'; item: LibraryItem }
	| { type: 'remove'; ref: ItemRef }
	| { type: 'favorite'; item: LibraryItem; value: boolean }
	| { type: 'enrich'; item: LibraryItem }
	/** Takes the pictures as they are now, also instead of others. */
	| { type: 'redress'; item: LibraryItem };

/** Same page on the same source, or an entry saved from TMDB before a source was known. */
export function samePage(item: LibraryItem, ref: ItemRef): boolean {
	if (item.kind !== ref.kind) return false;
	if (item.provider && ref.provider) return item.provider === ref.provider && item.slug === ref.slug;
	return Boolean(item.tmdbId) && item.tmdbId === ref.tmdbId;
}

/** The same film or series, whichever source it was saved from. */
export const sameTitle = (item: LibraryItem, ref: ItemRef): boolean =>
	samePage(item, ref) || (item.kind === ref.kind && Boolean(item.tmdbId) && item.tmdbId === ref.tmdbId);

/** Applies a change. Returns the same array when nothing changed. */
export function applyOp(list: LibraryItem[], op: ListOp): LibraryItem[] {
	switch (op.type) {
		case 'add':
			return list.some((i) => sameTitle(i, op.item)) ? list : [op.item, ...list];
		case 'remove': {
			const next = list.filter((i) => !sameTitle(i, op.ref));
			return next.length === list.length ? list : next;
		}
		case 'favorite': {
			// Hearting a title that isn't saved yet also saves it.
			if (!list.some((i) => sameTitle(i, op.item))) {
				return op.value ? [{ ...op.item, favorite: true }, ...list] : list;
			}
			return map(list, op.item, (i) =>
				Boolean(i.favorite) === op.value ? i : { ...i, favorite: op.value }
			);
		}
		case 'redress':
			return map(list, op.item, (i) => redress(i, op.item));
		case 'enrich':
			return map(list, op.item, (i) => (samePage(i, op.item) ? enrich(i, op.item) : i));
	}
}

function map(list: LibraryItem[], ref: ItemRef, change: (item: LibraryItem) => LibraryItem) {
	let changed = false;
	const next = list.map((item) => {
		if (!sameTitle(item, ref)) return item;
		const result = change(item);
		changed ||= result !== item;
		return result;
	});
	return changed ? next : list;
}

/** What a changed list means for the server: only the titles that differ. */
export function listPatch(before: LibraryItem[], after: LibraryItem[]) {
	const had = new Set(before);
	return {
		set: after.filter((item) => !had.has(item)),
		remove: before
			.filter((item) => !after.some((i) => samePage(i, item)))
			.map(({ provider, kind, slug, tmdbId, title }) =>
				prune({ provider, kind, slug, tmdbId, title })
			)
	};
}

const FILL = ['tmdbId', 'poster', 'backdrop', 'logo', 'bannerLogo', 'years', 'description'] as const;

/** Fills in what an entry lacks and takes over new episodes. Chosen artwork is never replaced. */
function enrich(item: LibraryItem, fresh: LibraryItem): LibraryItem {
	const missing = Object.fromEntries(
		FILL.filter((key) => item[key] == null && fresh[key] != null).map((key) => [key, fresh[key]])
	);
	const seasons =
		fresh.seasons?.length && JSON.stringify(fresh.seasons) !== JSON.stringify(item.seasons)
			? { seasons: fresh.seasons }
			: {};
	const change = { ...missing, ...seasons };
	return Object.keys(change).length ? prune({ ...item, ...change }) : item;
}

const PICTURES = ['poster', 'backdrop', 'logo', 'bannerLogo'] as const;
function redress(item: LibraryItem, fresh: LibraryItem): LibraryItem {
	if (PICTURES.every((key) => (item[key] ?? null) === (fresh[key] ?? null))) return item;
	return prune({ ...item, ...Object.fromEntries(PICTURES.map((key) => [key, fresh[key]])) });
}

export type ProgressMap = Record<string, Progress>;

/** Joins two progress maps. The newest entry of each episode wins. */
export function mergeProgress(base: ProgressMap, extra: ProgressMap): ProgressMap {
	let next = base;
	for (const [key, entry] of Object.entries(extra)) {
		const have = next[key];
		if (have && have.at >= entry.at) continue;
		if (next === base) next = { ...base };
		next[key] = entry;
	}
	return next;
}
