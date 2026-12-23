import type { Episode, Kind, LibraryItem, Progress, Provider, Title } from './types.ts';

export const providerName = (id: string, providers: readonly Provider[] | undefined) =>
	providers?.find((p) => p.id === id)?.label ?? id;

/** Whether there is something to play. Servers that don't say have it. */
export const canPlay = (thing: { playable?: boolean } | undefined) => thing?.playable !== false;

/** The sources to pick from. TMDB only knows about titles, so it isn't a place to go. */
export const placesToWatch = (providers: readonly Provider[] | undefined) =>
	(providers ?? []).filter(canPlay);

/** Lowercase without accents: "Perníkový táta" → "pernikovy tata". */
export const fold = (text: string) =>
	text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.trim();

export const watched = (p: Pick<Progress, 't' | 'd'> | undefined) =>
	Boolean(p && p.d > 0 && p.t / p.d > 0.9);

/** "2h 49m" */
export function runtime(minutes: number | null | undefined): string | undefined {
	if (!minutes) return undefined;
	const hours = Math.floor(minutes / 60);
	return [hours && `${hours}h`, minutes % 60 && `${minutes % 60}m`].filter(Boolean).join(' ');
}

/** "18.4 GB" */
export function bytes(size: number): string {
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	const unit = Math.min(units.length - 1, Math.max(0, Math.floor(Math.log10(size || 1) / 3)));
	const value = size / 1000 ** unit;
	return `${unit < 2 || value >= 100 ? Math.round(value) : +value.toFixed(1)} ${units[unit]}`;
}

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
/** "18 Feb 2022" from "2022-02-18". The same on the server and in every browser. */
export function day(date: string | null | undefined): string | undefined {
	const [, year, month, number] = date?.match(/^(\d{4})-(\d\d)-(\d\d)/) ?? [];
	return year ? `${Number(number)} ${MONTHS[Number(month) - 1]} ${year}` : undefined;
}

/** "1 title", "3 titles" */
export const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export const fraction = (p: Pick<Progress, 't' | 'd'> | undefined) =>
	p && p.d > 0 ? Math.min(1, Math.max(0, p.t / p.d)) : 0;

type EpisodeList = { seasons?: { number: number; episodes: Episode[] }[] };
export type FlatEpisode = { season: number; episode: Episode };

/** Every episode in order. */
export const flatEpisodes = (title: EpisodeList | undefined): FlatEpisode[] =>
	(title?.seasons ?? []).flatMap((s) => s.episodes.map((episode) => ({ season: s.number, episode })));

export const episodeLabel = ({ season, episode }: FlatEpisode) =>
	`S${season} E${episode.number ?? 0}`;

export function nextEpisode(title: EpisodeList | undefined, code: string): FlatEpisode | undefined {
	const all = flatEpisodes(title);
	const i = all.findIndex((e) => e.episode.code === code);
	const next = i < 0 ? undefined : all[i + 1];
	// A missing episode ends the run: jumping over it would spoil it.
	return next && canPlay(next.episode) ? next : undefined;
}

export const progressKey = (provider: string, kind: string, slug: string, code: string) =>
	`${provider}:${kind}:${slug}/${code}`;

/** The vault entry for a title. Episodes keep only what the vault shows without a fetch. */
export function libraryItem(title: Title, at: number): LibraryItem {
	const meta = title.meta ?? undefined;
	return prune({
		provider: title.provider,
		kind: title.kind,
		slug: title.slug,
		tmdbId: meta?.tmdbId,
		title: title.title,
		poster: meta?.poster ?? title.poster,
		backdrop: meta?.backdrop,
		logo: meta?.logo,
		bannerLogo: meta?.banner,
		years: title.years,
		description: title.description ?? meta?.overview,
		seasons: title.seasons.map((s) => ({
			number: s.number,
			episodes: s.episodes.map(({ code, number, title }) => prune({ code, number, title }))
		})),
		at
	});
}

/** A title from its vault entry, to show while the fresh one loads. */
export function titleFromItem(item: LibraryItem, playable?: boolean): Title | undefined {
	if (!item.provider || !item.slug) return undefined;
	if (!item.seasons?.length && item.kind !== 'movie') return undefined;
	return {
		provider: item.provider,
		providerLabel: item.provider,
		kind: item.kind,
		slug: item.slug,
		title: item.title,
		description: item.description,
		years: item.years,
		poster: item.poster,
		seasons: item.seasons ?? [],
		meta: {
			tmdbId: item.tmdbId ?? 0,
			title: item.title,
			poster: item.poster,
			backdrop: item.backdrop,
			logo: item.logo,
			banner: item.bannerLogo,
			genres: [],
			cast: [],
			directors: []
		},
		alternatives: [],
		...(playable === undefined ? {} : { playable })
	};
}

/** Leaves out empty fields, the way the server stores entries. */
export function prune<T extends object>(value: T): T {
	return Object.fromEntries(
		Object.entries(value).filter(([, v]) => v !== undefined && v !== null)
	) as T;
}

export const titleHref = (t: { provider: string; kind: Kind; slug: string }) =>
	`/title/${t.provider}/${t.kind}/${t.slug}`;
export const watchHref = (t: { provider: string; kind: Kind; slug: string }, code: string) =>
	`/watch/${t.provider}/${t.kind}/${t.slug}/${code}`;
export const tmdbHref = (t: { kind: Kind; tmdbId: number }) => `/tmdb/${t.kind}/${t.tmdbId}`;

/** Where a vault entry leads: its page on a source, or the TMDB lookup that finds one. */
export const itemHref = (i: LibraryItem) =>
	i.provider && i.slug
		? titleHref({ provider: i.provider, kind: i.kind, slug: i.slug })
		: i.tmdbId
			? tmdbHref({ kind: i.kind, tmdbId: i.tmdbId })
			: '/library';
