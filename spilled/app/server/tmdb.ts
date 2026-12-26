import { readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/**
 * What TMDB knows about films and series: pictures, logos, episodes and people. Finished
 * answers are kept, also on disk, so a page only waits for them once.
 */
export type Kind = 'movie' | 'series';
export type Film = {
	tmdbId: number;
	imdbId?: string | undefined;
	title: string;
	overview?: string | undefined;
	poster?: string | undefined;
	/** Without words, for behind a page. */
	backdrop?: string | undefined;
	logo?: string | undefined;
	/** A wide picture with the title on it. */
	banner?: string | undefined;
	year?: string | undefined;
	/** What people speak in it before anyone dubs it. */
	language?: string | undefined;
	rating?: number | undefined;
	runtime?: number | undefined;
	genres: string[];
	cast: { id: number; name: string; role?: string | undefined; photo?: string | undefined }[];
	directors: string[];
};
export type FilmEpisode = {
	season: number;
	number: number;
	title?: string | undefined;
	overview?: string | undefined;
	still?: string | undefined;
	airDate?: string | undefined;
};
export type Picture = { thumb: string; url: string; language: string | null };
export type Pictures = Record<'posters' | 'backdrops' | 'logos' | 'banners', Picture[]>;

const API = 'https://api.themoviedb.org/3';
const IMAGES = 'https://image.tmdb.org/t/p';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const AT_ONCE = 12;
const TIMEOUT = 10_000;
const MOST_KEPT = 6000;

/** Read field by field: nothing here is promised. */
type Raw = any;
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value : []);
const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
const image = (path: unknown, size: string) =>
	typeof path === 'string' && path.startsWith('/') ? `${IMAGES}/${size}${path}` : undefined;
const yearOf = (item: Raw) => /^\d{4}/.exec(item.release_date ?? item.first_air_date ?? '')?.[0];
const pathOf = (kind: Kind) => (kind === 'movie' ? 'movie' : 'tv');
const rating = (value: unknown) =>
	typeof value === 'number' && value > 0 ? Math.round(value * 10) / 10 : undefined;

/** A name without accents and punctuation: sources write them in their own way. */
export const plainName = (name: string) =>
	name
		.toLowerCase()
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.replace(/&/g, ' and ')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();

const namesOf = (item: Raw): string[] =>
	[item.title, item.name, item.original_title, item.original_name].filter((name) => typeof name === 'string');

/** "Matrix" and "The Matrix" are the same film. */
const bare = (name: string) => plainName(name).replace(/^(the|a|an) /, '');

/**
 * The best known title with this name. A longer or shorter form of a name counts for the first
 * result ("Cosmos: A Spacetime Odyssey"), and with the right year any name does.
 */
export function pick(name: string, results: readonly Raw[], year?: string): number | undefined {
	const wanted = bare(name);
	const fits = (item: Raw) => {
		const have = yearOf(item);
		return !year || !have || Math.abs(Number(have) - Number(year)) <= 1;
	};
	const right = results.filter(fits);
	const exact = right
		.filter((item) => namesOf(item).some((n) => bare(n) === wanted))
		.sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0));
	if (exact[0]) return exact[0].id;
	if (year) return right.slice(0, 3)[0]?.id;
	const [first] = right;
	const close = (n: string) => n.length > 3 && (wanted.startsWith(`${n} `) || n.startsWith(`${wanted} `));
	return first && namesOf(first).some((n) => close(bare(n))) ? first.id : undefined;
}

/** The most liked picture, in English first when it has words. */
function best(items: unknown, words: boolean): string | undefined {
	const [found] = list(items)
		.filter((item) => (typeof item.iso_639_1 === 'string') === words && !/\.svg$/i.test(item.file_path ?? ''))
		.sort((a, b) => Number(b.iso_639_1 === 'en') - Number(a.iso_639_1 === 'en') || (b.vote_count ?? 0) - (a.vote_count ?? 0));
	return image(found?.file_path, 'original');
}

type Kept = { until: number; value: unknown };

export class Tmdb {
	readonly #key: string;
	readonly #fetch: typeof globalThis.fetch;
	readonly #file: string | undefined;
	readonly #kept = new Map<string, Kept>();
	readonly #asking = new Map<string, Promise<unknown>>();
	#running = 0;
	readonly #waiting: (() => void)[] = [];
	#saving: ReturnType<typeof setTimeout> | undefined;

	constructor(key: string, options: { file?: string | undefined; fetch?: typeof globalThis.fetch } = {}) {
		this.#key = key;
		this.#file = options.file;
		this.#fetch = options.fetch ?? globalThis.fetch;
		if (this.#file) {
			try {
				this.#kept = new Map(JSON.parse(readFileSync(this.#file, 'utf8')) as [string, Kept][]);
			} catch {
				// The first start, or a file cut short: everything is asked again.
			}
		}
	}

	/** The id of a title known only by its names. `null` when TMDB has none like it. */
	find(kind: Kind, names: readonly string[], year?: string): Promise<number | null> {
		const wanted = [...new Map(names.filter(plainName).map((name) => [plainName(name), name])).values()];
		return this.#keep(`find:${kind}:${wanted.map(plainName).join('|')}:${year ?? ''}`, 14 * DAY, async () => {
			// Czech answers carry the Czech names, which is what some sources use.
			for (const language of ['en-US', 'cs-CZ']) {
				for (const name of wanted) {
					const found = await this.#get(`/search/${pathOf(kind)}`, { query: name, language, include_adult: 'false' });
					const id = pick(name, list(found?.results), year);
					if (id) return id;
				}
			}
			return null;
		});
	}

	/** Films and series that go by this name in any language, the likeliest first, with their names here. */
	search(query: string): Promise<{ kind: Kind; id: number; names: string[] }[]> {
		return this.#keep(`search:${plainName(query)}`, DAY, async () => {
			// TMDB looks through every name either way. The language is that of the names it answers with.
			const pages = await Promise.all(
				['en-US', 'cs-CZ', 'sk-SK'].map((language) => this.#get('/search/multi', { query, language, include_adult: 'false' }))
			);
			const found = new Map<string, { kind: Kind; id: number; names: string[]; votes: number }>();
			for (const item of pages.flatMap((page) => list(page?.results))) {
				if (item.media_type !== 'movie' && item.media_type !== 'tv') continue;
				const key = `${item.media_type}:${item.id}`;
				const one = found.get(key) ?? { kind: item.media_type === 'tv' ? 'series' : 'movie', id: item.id, names: [], votes: item.vote_count ?? 0 };
				one.names = [...new Set([...one.names, ...namesOf(item)])];
				found.set(key, one);
			}
			const all = [...found.values()];
			// Hardly anyone has seen the rest, so no source has them, unless there is nothing else.
			const known = all.filter((one) => one.votes >= 20);
			return (known.length ? known : all).map(({ kind, id, names }) => ({ kind, id, names }));
		});
	}

	/** What a title is called where the sources are from. */
	names(kind: Kind, id: number): Promise<string[]> {
		return this.#keep(`names:${kind}:${id}`, 14 * DAY, async () => {
			const d = await this.#get(`/${pathOf(kind)}/${id}/translations`, {});
			return ['cs', 'sk'].flatMap((language) => {
				const its = list(d?.translations).find((one) => one.iso_639_1 === language)?.data;
				return text(its?.title) ?? text(its?.name) ?? [];
			});
		});
	}

	film(kind: Kind, id: number): Promise<Film | null> {
		return this.#keep(`film:2:${kind}:${id}`, 3 * DAY, async () => {
			const d = await this.#get(`/${pathOf(kind)}/${id}`, {
				append_to_response: 'credits,external_ids,images',
				include_image_language: 'en,null'
			});
			if (!d) return null;
			const directors = list(d.credits?.crew).filter((person) => person.job === 'Director');
			return {
				tmdbId: id,
				imdbId: text(d.imdb_id) ?? text(d.external_ids?.imdb_id),
				title: d.title ?? d.name ?? '',
				overview: text(d.overview),
				poster: image(d.poster_path, 'w500'),
				backdrop: best(d.images?.backdrops, false) ?? image(d.backdrop_path, 'original'),
				logo: best(d.images?.logos, true) ?? best(d.images?.logos, false),
				banner: best(d.images?.backdrops, true),
				year: yearOf(d),
				language: text(d.original_language),
				rating: rating(d.vote_average),
				runtime: d.runtime ?? list(d.episode_run_time)[0],
				genres: list(d.genres).flatMap((genre) => text(genre.name) ?? []),
				cast: list(d.credits?.cast)
					.slice(0, 12)
					.map((person) => ({
						id: person.id,
						name: person.name ?? '',
						role: text(person.character),
						photo: image(person.profile_path, 'w185')
					})),
				directors: [
					...new Set((directors.length ? directors : list(d.created_by)).flatMap((person) => text(person.name) ?? []))
				]
			};
		});
	}

	episodes(id: number, seasons: readonly number[]): Promise<FilmEpisode[]> {
		const wanted = [...new Set(seasons)].filter((season) => season >= 0).sort((a, b) => a - b).slice(0, 60);
		return this.#keep(`episodes:${id}:${wanted.join(',')}`, 12 * HOUR, async () => {
			const found: FilmEpisode[] = [];
			// TMDB adds at most twenty to one answer.
			for (let at = 0; at < wanted.length; at += 20) {
				const some = wanted.slice(at, at + 20);
				const page = await this.#get(`/tv/${id}`, {
					append_to_response: some.map((season) => `season/${season}`).join(',')
				});
				for (const season of some) {
					for (const episode of list(page?.[`season/${season}`]?.episodes)) {
						found.push({
							season,
							number: episode.episode_number,
							title: text(episode.name),
							overview: text(episode.overview),
							still: image(episode.still_path, 'w300'),
							airDate: text(episode.air_date)
						});
					}
				}
			}
			return found;
		});
	}

	/** Every picture to pick from. */
	pictures(kind: Kind, id: number): Promise<Pictures | null> {
		return this.#keep(`pictures:${kind}:${id}`, DAY, async () => {
			const d = await this.#get(`/${pathOf(kind)}/${id}/images`, { include_image_language: 'en,cs,sk,null' });
			if (!d) return null;
			const some = (items: Raw[], small: string) =>
				items.slice(0, 60).flatMap((item) => {
					const thumb = image(item.file_path, small);
					const url = image(item.file_path, 'original');
					return thumb && url ? { thumb, url, language: text(item.iso_639_1) ?? null } : [];
				});
			const wide = list(d.backdrops);
			return {
				posters: some(list(d.posters), 'w342'),
				backdrops: some(wide.filter((item) => !item.iso_639_1), 'w300'),
				logos: some(list(d.logos).filter((item) => !/\.svg$/i.test(item.file_path ?? '')), 'w500'),
				banners: some(wide.filter((item) => item.iso_639_1), 'w300')
			};
		});
	}

	person(id: number) {
		return this.#keep(`person:${id}`, 7 * DAY, async () => {
			const d = await this.#get(`/person/${id}`, { append_to_response: 'combined_credits' });
			if (!d) return null;
			const known = [
				...list(d.combined_credits?.cast),
				...list(d.combined_credits?.crew).filter((credit) => credit.job === 'Director')
			]
				.filter((credit) => credit.poster_path && ['movie', 'tv'].includes(credit.media_type))
				.sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0));
			const once = [...new Map(known.map((credit) => [`${credit.media_type}:${credit.id}`, credit])).values()];
			return {
				id,
				name: text(d.name) ?? '',
				biography: text(d.biography) ?? null,
				photo: image(d.profile_path, 'h632') ?? null,
				born: text(d.birthday) ?? null,
				place: text(d.place_of_birth) ?? null,
				knownFor: text(d.known_for_department) ?? null,
				credits: once.slice(0, 40).map((credit) => ({
					tmdbId: credit.id as number,
					kind: (credit.media_type === 'movie' ? 'movie' : 'series') as Kind,
					title: credit.title ?? credit.name ?? '',
					year: yearOf(credit),
					poster: image(credit.poster_path, 'w342'),
					backdrop: image(credit.backdrop_path, 'w1280'),
					rating: rating(credit.vote_average)
				}))
			};
		});
	}

	/** Banners and posters of what is popular, all with the name on them. */
	popular(): Promise<{ banner?: string | undefined; poster?: string | undefined }[]> {
		return this.#keep('popular-named', DAY, async () => {
			const pages = await Promise.all(['1', '2'].map((page) => this.#get('/trending/all/week', { page })));
			const known = pages.flatMap((page) => list(page?.results)).filter((item) => item.media_type === 'movie' || item.media_type === 'tv');
			const films = await Promise.all(known.map((item) => this.film(item.media_type === 'tv' ? 'series' : 'movie', item.id).catch(() => null)));
			return films.flatMap((film) => (film && (film.banner || film.poster) ? { banner: film.banner, poster: film.poster } : []));
		});
	}

	/** Writes what is known, for the next start. */
	async save(): Promise<void> {
		clearTimeout(this.#saving);
		this.#saving = undefined;
		if (!this.#file) return;
		const now = Date.now();
		const entries = [...this.#kept].filter(([, kept]) => kept.until > now).slice(-MOST_KEPT);
		try {
			await mkdir(dirname(this.#file), { recursive: true });
			await writeFile(`${this.#file}.tmp`, JSON.stringify(entries));
			await rename(`${this.#file}.tmp`, this.#file);
		} catch (cause) {
			console.warn('Film data could not be saved:', (cause as Error).message);
		}
	}

	#keep<T>(key: string, time: number, load: () => Promise<T>): Promise<T> {
		const kept = this.#kept.get(key);
		if (kept && kept.until > Date.now()) return Promise.resolve(kept.value as T);
		const asking = this.#asking.get(key);
		if (asking) return asking as Promise<T>;
		const work = load()
			.then((value) => {
				this.#kept.delete(key);
				// Something new may be added any day.
				this.#kept.set(key, { until: Date.now() + (value === null ? Math.min(time, DAY) : time), value });
				if (this.#kept.size > MOST_KEPT) this.#kept.delete(this.#kept.keys().next().value!);
				if (this.#file) (this.#saving ??= setTimeout(() => void this.save(), 5000)).unref?.();
				return value;
			})
			.finally(() => this.#asking.delete(key));
		this.#asking.set(key, work);
		return work;
	}

	/** TMDB's answer, or `null` when it has no such thing. */
	async #get(path: string, query: Record<string, string>): Promise<Raw> {
		if (this.#running >= AT_ONCE) await new Promise<void>((go) => this.#waiting.push(go));
		this.#running++;
		try {
			const params = new URLSearchParams({ ...query, api_key: this.#key });
			for (let attempt = 1; ; attempt++) {
				const response = await this.#fetch(`${API}${path}?${params}`, { signal: AbortSignal.timeout(TIMEOUT) }).catch(() => {
					// Without the cause, which may hold the address and so the key.
					throw new Error('TMDB cannot be reached.');
				});
				if (response.ok) return await response.json();
				if (response.status === 404) return null;
				if (response.status !== 429 || attempt === 3) throw new Error(`TMDB answered ${response.status}.`);
				await new Promise((go) => setTimeout(go, 1000 * attempt));
			}
		} finally {
			this.#running--;
			this.#waiting.shift()?.();
		}
	}
}
