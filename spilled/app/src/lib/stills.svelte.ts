import { browser } from '$app/env';
import { untrack } from 'svelte';
import { episodeLabel, flatEpisodes } from './api/format.ts';
import { reads, type Kind, type Progress, type Title } from './api/index.ts';
import * as disk from './api/persist.ts';

type Asked = Pick<Progress, 'provider' | 'kind' | 'slug' | 'tmdbId' | 'code' | 'label' | 'still'>;
type Ref = { provider: string; kind: Kind; slug: string };

/** The picture of one episode. Sources name their episodes in their own way, so the label counts too. */
export const stillIn = (title: Title | undefined, { code, label }: Pick<Asked, 'code' | 'label'>) => {
	const all = flatEpisodes(title);
	const found =
		all.find(({ episode }) => episode.code === code) ?? all.find((e) => label && episodeLabel(e) === label);
	return found?.episode.still ?? undefined;
};

/** Where to look for it: at the source, then at TMDB. */
export function placesOf({ provider, kind, slug, tmdbId }: Asked): Ref[] {
	if (kind !== 'series') return [];
	const places: Ref[] = [];
	if (provider && slug) places.push({ provider, kind, slug });
	if (tmdbId && provider !== 'tmdb') places.push({ provider: 'tmdb', kind, slug: String(tmdbId) });
	return places;
}

const keyOf = (p: Asked) => `${p.provider ?? 'tmdb'}:${p.slug ?? p.tmdbId}:${p.code}`;
const DISK = 'stills';
const KEEP = 60;
/** Titles asked for at the same time, so a long row doesn't hold up anything else. */
const AT_ONCE = 3;

/**
 * Pictures of the episodes someone is about to watch. What was saved while watching only has
 * the picture of the series, so they come from its title, once, and stay on this device.
 */
class Stills {
	#known = $state.raw<Record<string, string>>({});
	#asked = new Set<string>();
	#restored: Promise<void> | undefined;

	of(p: Asked): string | undefined {
		return this.#known[keyOf(p)] ?? p.still ?? undefined;
	}

	/** Looks up those that aren't known yet. Browser only. */
	want(list: readonly Asked[]): void {
		if (browser) untrack(() => void this.#look(list));
	}

	/** Someone else is about to use this browser. */
	forget(): void {
		this.#known = {};
		this.#asked.clear();
	}

	async #look(list: readonly Asked[]): Promise<void> {
		this.#keep(Object.fromEntries(list.flatMap((p) => (p.still ? [[keyOf(p), p.still]] : []))));
		this.#restored ??= disk
			.read<{ data: Record<string, string> }>('responses', DISK)
			.then((stored) => void (stored && (this.#known = { ...stored.data, ...this.#known })));
		await this.#restored;
		const waiting = list.filter((p) => !this.of(p) && placesOf(p).length && !this.#asked.has(keyOf(p))).values();
		const next = async () => {
			for (const p of waiting) {
				this.#asked.add(keyOf(p));
				for (const place of placesOf(p)) {
					const title = reads().title(place);
					await title.ready;
					const still = stillIn(title.data, p);
					if (!still) continue;
					this.#keep({ [keyOf(p)]: still });
					break;
				}
			}
		};
		await Promise.all(Array.from({ length: AT_ONCE }, next));
	}

	#keep(found: Record<string, string>): void {
		const fresh = Object.entries(found).filter(([key, url]) => this.#known[key] !== url);
		if (!fresh.length) return;
		const changed = new Set(fresh.map(([key]) => key));
		const rest = Object.entries(this.#known).filter(([key]) => !changed.has(key));
		this.#known = Object.fromEntries([...rest, ...fresh].slice(-KEEP));
		void disk.write('responses', DISK, { at: Date.now(), data: this.#known });
	}
}

export const stills = new Stills();
