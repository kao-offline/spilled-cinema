import { readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Backend } from './backend.ts';
import { findSkips } from './skips.ts';
import { plainName, type Film, type Kind, type Tmdb } from './tmdb.ts';

/**
 * Sits in front of sources that only know names and small posters. It adds what TMDB knows,
 * and makes one title of the same film or series on several sources: one search result, one
 * page, and all its players together.
 */
type Ref = { provider: string; kind: Kind; slug: string };
type Item = Ref & {
	title: string;
	altTitle?: string | null;
	years?: string | null;
	poster?: string | null;
	image?: string | null;
	code?: string | null;
	audio?: string[];
	tmdbId?: number;
	banner?: string | undefined;
	backdrop?: string | undefined;
	logo?: string | undefined;
	[more: string]: unknown;
};
type Episode = {
	code: string;
	number?: number | null;
	title?: string | null;
	still?: string | null;
	overview?: string | null;
	airDate?: string | null;
	playable?: boolean;
	[more: string]: unknown;
};
type Title = Ref & {
	title: string;
	altTitle?: string | null;
	years?: string | null;
	poster?: string | null;
	playable?: boolean;
	seasons: { number: number; episodes: Episode[] }[];
	[more: string]: unknown;
};
type Feed = { id: string; title: string; wide: boolean; items: Item[] };
type Language = { id: string; label: string };
type Player = { id: string; [more: string]: unknown };
export type Choice = Partial<Record<'poster' | 'backdrop' | 'logo' | 'banner', string>>;

export type FilmDataOptions = {
	/** Without it only the same names are joined. */
	tmdb?: Tmdb | undefined;
	/** Where chosen artwork is kept. */
	artworkFile?: string | undefined;
	/** Whether this visitor may choose artwork for everyone. */
	mayChoose?: (request: Request, clientIp: string) => Promise<boolean>;
	fetch?: typeof globalThis.fetch;
	/** How long an answer waits for what is only nice to have, in milliseconds. */
	patience?: number;
};

const HOUR = 3_600_000;
const SEPARATOR = '~';
const PART = '([^/]+)';
const TITLE = new RegExp(`^/api/titles/${PART}/(movie|series)/${PART}(?:/(languages)|/${PART}/(play|players|skips))?$`);

const json = (value: unknown, status = 200) => Response.json(value, { status });
const refKey = ({ provider, kind, slug }: Ref) => `${provider}:${kind}:${slug}`;
const pathOf = ({ provider, kind, slug }: Ref) =>
	`/api/titles/${encodeURIComponent(provider)}/${kind}/${encodeURIComponent(slug)}`;
const yearOf = (years: string | null | undefined) => /\d{4}/.exec(years ?? '')?.[0];
/** A source may cut long names: "Hrbáč, duch města Pař..". */
const isCut = (title: string) => /(?:\.{2,}|…)$/.test(title);
/** Then its address still has all the words, and often the year. */
const inSlug = (slug: string) => /^(.*?)(?:-((?:19|20)\d{2}))?$/.exec(slug)!;
const namesOf = (item: { title: string; altTitle?: string | null; slug: string }) =>
	[isCut(item.title) ? inSlug(item.slug)[1]!.replaceAll('-', ' ') : item.title, item.altTitle].filter(
		(name): name is string => Boolean(name)
	);

/** What `work` brings, or `undefined` when it takes too long or fails. It goes on by itself. */
function within<T>(work: Promise<T>, time: number): Promise<T | undefined> {
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve(undefined), time);
		work.then(resolve, () => resolve(undefined)).finally(() => clearTimeout(timer));
	});
}

/** "s02e05", whatever a source calls its episodes. */
const numbered = (season: number, number: number) =>
	`s${String(season).padStart(2, '0')}e${String(number).padStart(2, '0')}`;
function numbersOf(season: number, episode: Episode): [number, number] | undefined {
	const [, s, e] = /s(\d+)e(\d+)/i.exec(episode.code) ?? [];
	const number = episode.number ?? (e ? Number(e) : undefined);
	return number === undefined ? undefined : [s ? Number(s) : season, number];
}

/** The same rows of several sources under one name. */
const ROWS: [RegExp, string, string][] = [
	[/subtitl|titulk/i, 'subtitled', 'New with subtitles'],
	[/dub|dab/i, 'dubbed', 'New dubbed'],
	[/episode|epizod|díl/i, 'episodes', 'New episodes'],
	[/film|movie/i, 'films', 'New films'],
	[/serie|seriál|show/i, 'series', 'New series']
];
const ORDER = ['episodes', 'films', 'series', 'dubbed', 'subtitled'];
/** A row with fewer looks like a mistake. */
const LEAST = 4;
/** How long finding a title on the other sources may take once nothing else plays. */
const OTHERS = 12_000;
/** How many other names of what someone looks for are tried. */
const NAMES = 6;
/** How long a page that already plays waits for episodes only another source has. */
const EXTRA = 900;

export function withFilmData(media: Backend, options: FilmDataOptions = {}): Backend {
	const { tmdb, artworkFile, mayChoose = async () => false, patience = 3500 } = options;
	const fetcher = options.fetch ?? globalThis.fetch;

	// --------------------------------------------------------------- chosen artwork

	let choices: Record<string, Choice> = {};
	if (artworkFile) {
		try {
			choices = JSON.parse(readFileSync(artworkFile, 'utf8')) as Record<string, Choice>;
		} catch {
			// Nobody has chosen any yet.
		}
	}
	let writing: Promise<unknown> = Promise.resolve();
	function keepChoices(): Promise<void> {
		const work = writing.then(async () => {
			if (!artworkFile) return;
			await mkdir(dirname(artworkFile), { recursive: true });
			await writeFile(`${artworkFile}.tmp`, JSON.stringify(choices, null, '\t'));
			await rename(`${artworkFile}.tmp`, artworkFile);
		});
		writing = work.catch(() => {});
		return work;
	}

	// ------------------------------------------------------------------ what TMDB says

	/** Which film a page of a source is. Its own page knows more names than a search does. */
	const ids = new Map<string, number>();

	async function filmOf(item: Ref & { title: string; altTitle?: string | null; years?: string | null }) {
		if (!tmdb) return undefined;
		const key = refKey(item);
		const id = ids.get(key) ?? (await tmdb.find(item.kind, namesOf(item), yearOf(item.years) ?? inSlug(item.slug)[2]));
		if (!id) return undefined;
		if (ids.size > 20_000) ids.clear();
		ids.set(key, id);
		const film = await tmdb.film(item.kind, id);
		return film ? dressed(item.kind, film) : undefined;
	}
	const dressed = (kind: Kind, film: Film): Film => {
		const choice = choices[`${kind}:${film.tmdbId}`];
		if (!choice) return film;
		// The usual banner doesn't fit a picture or lettering someone chose instead.
		const banner = choice.banner ?? (choice.backdrop || choice.logo ? undefined : film.banner);
		return { ...film, ...choice, banner };
	};

	/** Adds pictures to cards. Those TMDB is slow about come without, and are there next time. */
	async function dress<T extends Item>(items: T[]): Promise<T[]> {
		const until = Date.now() + patience;
		return Promise.all(
			items.map(async (item) => {
				const film = await within(filmOf(item), Math.max(0, until - Date.now()));
				if (!film) return item;
				const { tmdbId, poster, backdrop, logo, banner } = film;
				const title = isCut(item.title) ? film.title : item.title;
				const dressedItem = { ...item, title, tmdbId, backdrop, logo, banner };
				if ('image' in item) dressedItem.image = poster ?? item.image ?? null;
				else dressedItem.poster = poster ?? item.poster ?? null;
				return dressedItem;
			})
		);
	}

	// ------------------------------------------------------------------ one of several

	const same = (a: Item, b: Item) => {
		if (a.kind !== b.kind) return false;
		if (a.tmdbId && b.tmdbId) return a.tmdbId === b.tmdbId;
		const [one, other] = [yearOf(a.years), yearOf(b.years)];
		if (one && other && Math.abs(Number(one) - Number(other)) > 1) return false;
		const names = namesOf(a).map(plainName);
		return namesOf(b).some((name) => names.includes(plainName(name)));
	};
	/** Each title once, with what the others know about it. */
	function once(items: Item[]): Item[] {
		const result: Item[] = [];
		for (const item of items) {
			const at = result.findIndex((other) => same(other, item));
			if (at < 0) {
				result.push(item);
				continue;
			}
			const first = result[at]!;
			const audio = [...new Set([...(first.audio ?? []), ...(item.audio ?? [])])];
			result[at] = {
				...item,
				...Object.fromEntries(Object.entries(first).filter(([, value]) => value != null)),
				...(audio.length ? { audio } : {})
			} as Item;
		}
		return result;
	}
	function rows(feeds: Feed[]): Feed[] {
		const joined = new Map<string, Feed>();
		for (const feed of feeds) {
			const [, id = feed.id, title = feed.title.split(' · ').at(-1)!] = ROWS.find(([word]) => word.test(feed.title)) ?? [];
			const row = joined.get(id);
			if (row) row.items.push(...feed.items);
			else joined.set(id, { id, title, wide: true, items: [...feed.items] });
		}
		const place = (row: Feed) => (ORDER.indexOf(row.id) + 1 || ORDER.length + 1);
		const shown = new Set<Item>();
		return [...joined.values()]
			.sort((a, b) => place(a) - place(b))
			.map((row, n) => {
				// A source lists the same episode as new and as subtitled. Once is enough.
				const items = once(row.items).filter((item) => ![...shown].some((other) => same(other, item)));
				for (const item of items) shown.add(item);
				return { ...row, items, few: n > 0 && items.length < LEAST };
			})
			.filter((row) => row.items.length && !row.few)
			.map(({ few: _, ...row }) => row);
	}

	// ----------------------------------------------------------------------- asking media

	async function ask<T>(request: Request, clientIp: string, path: string): Promise<T | undefined> {
		const url = new URL(path, request.url);
		const headers = new Headers(request.headers);
		headers.delete('range');
		const response = await media.handle(new Request(url, { headers }), clientIp);
		if (!response?.ok) {
			await response?.body?.cancel();
			return undefined;
		}
		return (await response.json()) as T;
	}

	/** What the sources have under any of these names. */
	const hitsFor = async (request: Request, clientIp: string, names: readonly string[]) =>
		(await Promise.all(names.map((name) => ask<Item[]>(request, clientIp, `/api/search?q=${encodeURIComponent(name)}`).catch(() => undefined)))).flatMap(
			(hits) => hits ?? []
		);

	/** A search by any name: sources know a film by one, "Podfukáři" and not "Now You See Me". */
	const searched = new Map<string, { until: number; work: Promise<Item[]> }>();
	async function search(request: Request, clientIp: string): Promise<Response | null> {
		const url = new URL(request.url);
		const query = url.searchParams.get('q')?.trim() ?? '';
		const provider = url.searchParams.get('provider');
		const direct = media.handle(request, clientIp);
		direct.catch(() => {});
		const films = (query.length > 1 && tmdb && (await within(tmdb.search(query), patience))) || [];

		// "Podfukáři" finds "Podfukáři 2" as well, so that one needs no search of its own.
		const names: string[] = [];
		// And what is in front of a colon finds every part of "Pán prstenů: Dvě věže".
		for (const name of films.slice(0, 10).flatMap((film) => film.names.map((name) => name.split(': ')[0]!))) {
			const plain = plainName(name);
			if (plain.length < 2 || !/[a-z]/.test(plain)) continue;
			if (![query, ...names].some((other) => `${plain} `.startsWith(`${plainName(other)} `))) names.push(name);
		}
		const lasting = new Request(new URL('/', request.url), { headers: request.headers });
		const more = names.slice(0, NAMES).map((name) => {
			const path = `/api/search?q=${encodeURIComponent(name)}${provider ? `&provider=${encodeURIComponent(provider)}` : ''}`;
			const kept = searched.get(path);
			if (kept && kept.until > Date.now()) return within(kept.work, patience);
			const work = ask<Item[]>(lasting, clientIp, path).then((hits) => {
				if (!hits) searched.delete(path);
				return hits ?? [];
			});
			if (searched.size > 1000) searched.delete(searched.keys().next().value!);
			searched.set(path, { until: Date.now() + HOUR / 6, work });
			work.catch(() => searched.delete(path));
			return within(work, patience);
		});
		const [answer, ...others] = await Promise.all([direct, ...more]);
		const found = others.flatMap((hits) => hits ?? []);
		if (!answer?.ok && !found.length) return answer;
		const own = answer?.ok ? ((await answer.json()) as Item[]) : [];
		const asked = new Set(own.map(refKey));
		const hits = await dress([...new Map([...own, ...found].map((hit) => [refKey(hit), hit])).values()]);

		/** Its place among the films that go by the name, or -1. */
		const placeOf = (hit: Item) =>
			films.findIndex(({ kind, id, names }) =>
				kind !== hit.kind ? false : hit.tmdbId ? hit.tmdbId === id : namesOf(hit).some((name) => names.some((n) => plainName(n) === plainName(name)))
			);
		const right = hits
			.map((hit) => ({ hit, place: placeOf(hit), exact: namesOf(hit).some((name) => plainName(name) === plainName(query)) }))
			// What another name brought up has to be the film itself, not something that sounds like it.
			.filter(({ hit, place }) => place >= 0 || asked.has(refKey(hit)))
			.sort((a, b) => Number(b.exact) - Number(a.exact) || (a.place < 0 ? films.length : a.place) - (b.place < 0 ? films.length : b.place))
			.map(({ hit }) => hit);
		return json(provider ? right : once(right));
	}

	/** The same title on the other sources. */
	const links = new Map<string, { until: number; work: Promise<Item[]> }>();
	function linked(request: Request, clientIp: string, title: Title): Promise<Item[]> {
		const key = refKey(title);
		const kept = links.get(key);
		if (kept && kept.until > Date.now()) return kept.work;
		// It goes on when the visitor has left: the next one needs it too.
		const lasting = new Request(new URL('/', request.url), { headers: request.headers });
		const work = (async () => {
			const film = await filmOf(title).catch(() => undefined);
			const local = film ? await tmdb!.names(title.kind, film.tmdbId).catch(() => []) : [];
			const names = [...new Map([film?.title, ...namesOf(title), ...local].filter(Boolean).map((n) => [plainName(n!), n!])).values()];
			const me: Item = { ...title, altTitle: film?.title ?? title.altTitle, ...(film ? { tmdbId: film.tmdbId } : {}) } as Item;
			const found = await hitsFor(lasting, clientIp, names.slice(0, 4));
			const others = [...new Map(found.map((hit) => [refKey(hit), hit])).values()].filter(
				(hit) => hit.provider !== title.provider && hit.kind === title.kind
			);
			const known = await Promise.all(
				others.slice(0, 12).map(async (hit) => {
					const its = await filmOf(hit).catch(() => undefined);
					return its ? { ...hit, tmdbId: its.tmdbId } : hit;
				})
			);
			// One of each source: a second one is a different cut or a mistake.
			return [...new Map(known.filter((hit) => same(me, hit)).reverse().map((hit) => [hit.provider, hit])).values()];
		})();
		if (links.size > 2000) links.delete(links.keys().next().value!);
		links.set(key, { until: Date.now() + 6 * HOUR, work });
		work.catch(() => links.delete(key));
		return work;
	}
	const titleAt = (request: Request, clientIp: string, ref: Ref) => ask<Title>(request, clientIp, pathOf(ref));

	/** The title on every source that has it, the asked one first. */
	async function everywhere(request: Request, clientIp: string, ref: Ref, time = patience): Promise<Title[]> {
		const own = await titleAt(request, clientIp, ref);
		if (!own) return [];
		const others = await within(
			linked(request, clientIp, own).then((refs) => Promise.all(refs.map((other) => titleAt(request, clientIp, other)))),
			time
		);
		return [own, ...(others ?? []).filter((title): title is Title => title !== undefined)];
	}

	/** Where one episode is: its numbers, and its name on each source that can play it. */
	function placesOf(titles: Title[], code: string) {
		let numbers: [number, number] | undefined;
		for (const title of titles) {
			for (const season of title.seasons) {
				const episode = season.episodes.find((one) => one.code === code);
				if (episode) numbers ??= numbersOf(season.number, episode);
			}
		}
		const [, s, e] = /^s(\d+)e(\d+)$/i.exec(code) ?? [];
		if (s && e) numbers ??= [Number(s), Number(e)];
		const places = titles.flatMap((title, n) => {
			if (title.kind === 'movie') {
				const film = title.seasons[0]?.episodes[0];
				return [{ ref: title as Ref, code: n && film ? film.code : code }];
			}
			for (const season of title.seasons) {
				for (const episode of season.episodes) {
					const its = numbersOf(season.number, episode);
					const right = its && numbers ? its[0] === numbers[0] && its[1] === numbers[1] : !n && episode.code === code;
					if (right && episode.playable !== false) return [{ ref: title as Ref, code: episode.code }];
				}
			}
			return [];
		});
		return { numbers, places };
	}

	const outside = ({ provider, slug }: Ref, id: string) => [provider, slug, id].map(encodeURIComponent).join(SEPARATOR);
	function inside(kind: Kind, id: string): { ref: Ref; id: string } | undefined {
		const [provider, slug, own] = id.split(SEPARATOR).map(decodeURIComponent);
		return provider && slug && own ? { ref: { provider, kind, slug }, id: own } : undefined;
	}

	// ------------------------------------------------------------------------- answers

	async function whole(request: Request, clientIp: string, ref: Ref): Promise<Response | null> {
		const answer = await media.handle(request, clientIp);
		if (!answer?.ok) return answer;
		const own = (await answer.json()) as Title;
		const knowing = filmOf(own);
		// The episodes of this source are on their way before the others have answered.
		if (own.kind === 'series') {
			void knowing
				.then((film) => film && tmdb!.episodes(film.tmdbId, own.seasons.map((season) => season.number)))
				.catch(() => {});
		}
		const [film, others] = await Promise.all([
			within(knowing, patience),
			within(
				linked(request, clientIp, own).then((refs) => Promise.all(refs.map((other) => titleAt(request, clientIp, other)))),
				// What plays already doesn't wait long for more. The next visit has it.
				own.playable === false ? patience : Math.min(patience, EXTRA)
			)
		]);
		// Episodes another source has already, in their place.
		const seasons = new Map(own.seasons.map((season) => [season.number, [...season.episodes]]));
		for (const other of own.kind === 'series' ? (others ?? []) : []) {
			for (const season of other?.seasons ?? []) {
				for (const episode of season.episodes) {
					const numbers = numbersOf(season.number, episode);
					if (!numbers || episode.playable === false) continue;
					const list = seasons.get(numbers[0]) ?? [];
					const at = list.findIndex((one) => numbersOf(numbers[0], one)?.[1] === numbers[1]);
					if (at < 0) list.push({ ...episode, code: numbered(...numbers), number: numbers[1] });
					else if (list[at]!.playable === false) list[at] = { ...list[at]!, playable: true };
					seasons.set(numbers[0], list);
				}
			}
		}
		const details =
			film && own.kind === 'series'
				? await within(tmdb!.episodes(film.tmdbId, [...seasons.keys()]), patience)
				: undefined;
		const about = new Map((details ?? []).map((episode) => [numbered(episode.season, episode.number), episode]));
		const complete = [...seasons]
			.sort(([a], [b]) => a - b)
			.map(([number, episodes]) => ({
				number,
				episodes: episodes
					.map((episode) => {
						const numbers = numbersOf(number, episode);
						const its = numbers && about.get(numbered(...numbers));
						if (!its) return episode;
						return {
							...episode,
							number: numbers[1],
							title: its.title ?? episode.title,
							overview: its.overview,
							still: its.still ?? episode.still,
							airDate: its.airDate
						};
					})
					.sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
			}));
		return json({
			...own,
			...(film ? { meta: film, poster: film.poster ?? own.poster, years: own.years ?? film.year } : {}),
			seasons: complete,
			playable: own.playable !== false || (others ?? []).some((other) => other && other.playable !== false)
		});
	}

	/** Tells the sources what the film was made in: they only say which subtitles they have. */
	async function knowingOriginal(request: Request, clientIp: string, ref: Ref): Promise<Request> {
		const url = new URL(request.url);
		url.searchParams.delete('original');
		const film = tmdb && (await within(titleAt(request, clientIp, ref).then((own) => own && filmOf(own)), patience));
		if (film?.language) url.searchParams.set('original', film.language);
		return new Request(url, { headers: request.headers, signal: request.signal });
	}

	async function play(request: Request, clientIp: string, ref: Ref, code: string): Promise<Response | null> {
		const url = new URL(request.url);
		const chosen = inside(ref.kind, url.searchParams.get('source') ?? '');
		const at = (place: { ref: Ref; code: string }) => {
			const there = new URL(`${pathOf(place.ref)}/${encodeURIComponent(place.code)}/play`, url);
			for (const [name, value] of url.searchParams) there.searchParams.set(name, value);
			if (chosen) there.searchParams.set('source', chosen.id);
			return media.handle(new Request(there, { headers: request.headers, signal: request.signal }), clientIp);
		};
		const own = await titleAt(request, clientIp, ref);
		if (!own) return media.handle(request, clientIp);
		if (chosen) {
			const other = await titleAt(request, clientIp, chosen.ref);
			const place = placesOf([own, ...(other ? [other] : [])], code).places.find((p) => refKey(p.ref) === refKey(chosen.ref));
			const answer = place && (await at(place));
			if (!answer?.ok) return answer ?? json({ error: 'This source is gone.' }, 404);
			const stream = (await answer.json()) as Player;
			return json({ ...stream, id: outside(place!.ref, stream.id) });
		}
		let failure: Response | null = null;
		const [first] = placesOf([own], code).places;
		if (first) {
			const answer = await at(first);
			if (answer?.ok || url.searchParams.has('source')) return answer;
			failure = answer;
		}
		// Only now the others: they take longer to find than a stream does.
		const { places } = placesOf(await everywhere(request, clientIp, ref, OTHERS), code);
		for (const place of places) {
			if (refKey(place.ref) === refKey(ref)) continue;
			const answer = await at(place);
			if (!answer?.ok) {
				failure ??= answer;
				continue;
			}
			const stream = (await answer.json()) as Player;
			return json({ ...stream, id: outside(place.ref, stream.id) });
		}
		return failure ?? json({ error: 'This episode is not available.' }, 404);
	}

	async function players(request: Request, clientIp: string, ref: Ref, code: string): Promise<Response | null> {
		const { places } = placesOf(await everywhere(request, clientIp, ref), code);
		if (places.length < 2) return media.handle(request, clientIp);
		const { search } = new URL(request.url);
		const lists = await Promise.all(
			places.map(async (place) => {
				const path = `${pathOf(place.ref)}/${encodeURIComponent(place.code)}/players${search}`;
				const found = await ask<{ players: Player[] }>(request, clientIp, path);
				const own = refKey(place.ref) === refKey(ref);
				return (found?.players ?? []).map((player) => (own ? player : { ...player, id: outside(place.ref, player.id) }));
			})
		);
		return json({ players: lists.flat() });
	}

	async function languages(request: Request, clientIp: string, ref: Ref): Promise<Response | null> {
		const titles = await everywhere(request, clientIp, ref);
		if (titles.length < 2) return media.handle(request, clientIp);
		const { search } = new URL(request.url);
		const known = await Promise.all(
			titles.map((title) => ask<{ episodes: Record<string, Language[]> }>(request, clientIp, `${pathOf(title)}/languages${search}`))
		);
		const episodes: Record<string, Language[]> = { ...known[0]?.episodes };
		for (const [n, title] of titles.entries()) {
			if (!n) continue;
			for (const season of title.seasons) {
				for (const episode of season.episodes) {
					const its = known[n]?.episodes[episode.code];
					const numbers = numbersOf(season.number, episode);
					if (!its || !numbers) continue;
					// By the name the asked source gives it, when it has it.
					const own = titles[0]!.seasons
						.flatMap((s) => s.episodes.map((e) => ({ e, at: numbersOf(s.number, e) })))
						.find(({ at }) => at?.[0] === numbers[0] && at[1] === numbers[1]);
					const code = own?.e.code ?? numbered(...numbers);
					episodes[code] = [...new Map([...(episodes[code] ?? []), ...its].map((l) => [l.id, l])).values()];
				}
			}
		}
		return json({ episodes });
	}

	const skipped = new Map<string, { until: number; segments: unknown[] }>();
	async function skips(request: Request, clientIp: string, ref: Ref, code: string): Promise<Response> {
		const own = await titleAt(request, clientIp, ref);
		const film = own && (await filmOf(own).catch(() => undefined));
		if (!film) return json({ segments: [] });
		const { numbers } = placesOf([own], code);
		if (ref.kind === 'series' && !numbers) return json({ segments: [] });
		const key = `${ref.kind}:${film.tmdbId}:${numbers?.join('x') ?? ''}`;
		const kept = skipped.get(key);
		if (kept && kept.until > Date.now()) return json({ segments: kept.segments });
		const { segments, complete } = await findSkips(
			{
				tmdbId: film.tmdbId,
				imdbId: film.imdbId,
				episode: ref.kind === 'series' && numbers ? { season: numbers[0], number: numbers[1] } : undefined
			},
			fetcher
		);
		if (skipped.size > 5000) skipped.clear();
		skipped.set(key, { until: Date.now() + (complete ? 24 * HOUR : HOUR / 12), segments });
		return json({ segments });
	}

	async function artwork(request: Request, clientIp: string, ref: Ref): Promise<Response> {
		const title = await titleAt(request, clientIp, ref);
		if (!title) return json({ error: "This title isn't here." }, 404);
		const film = await filmOf(title);
		if (!film) return json({ error: 'There is no artwork for this title.' }, 404);
		if (request.method === 'GET') return json(await tmdb!.pictures(ref.kind, film.tmdbId));
		if (request.method !== 'PUT') return json({ error: 'Method not allowed.' }, 405);
		const { origin } = new URL(request.url);
		if ((request.headers.get('origin') ?? origin) !== origin) {
			return json({ error: 'This request must come from the same site.' }, 403);
		}
		if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
			return json({ error: 'Send this request as JSON.' }, 415);
		}
		if (!(await mayChoose(request, clientIp))) return json({ error: 'Sign in to choose artwork.', login: true }, 401);
		const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
		if (!body || typeof body !== 'object') return json({ error: 'Nothing was chosen.' }, 400);
		const key = `${ref.kind}:${film.tmdbId}`;
		if (body.reset === true) delete choices[key];
		else {
			const choice: Choice = {};
			for (const kind of ['poster', 'backdrop', 'logo', 'banner'] as const) {
				const url = body[kind];
				if (url === undefined) continue;
				if (typeof url !== 'string' || !/^https:\/\/image\.tmdb\.org\/t\/p\/(?:w\d+|original)\/[\w-]+\.\w+$/.test(url)) {
					return json({ error: 'This picture cannot be used.' }, 400);
				}
				choice[kind] = url;
			}
			choices[key] = { ...choices[key], ...choice };
		}
		await keepChoices();
		return new Response(null, { status: 204 });
	}

	async function match(request: Request, clientIp: string, kind: Kind, id: number): Promise<Response> {
		const film = await tmdb!.film(kind, id);
		if (!film) return json({ error: "TMDB doesn't know this title." }, 404);
		const names = [film.title, ...(await tmdb!.names(kind, id).catch(() => []))];
		const found = await hitsFor(request, clientIp, [...new Map(names.map((name) => [plainName(name), name])).values()]);
		const hits = [...new Map(found.map((hit) => [refKey(hit), hit])).values()];
		const known = await Promise.all(
			hits.filter((hit) => hit.kind === kind).slice(0, 20).map(async (hit) => ({ hit, its: await filmOf(hit).catch(() => undefined) }))
		);
		return json({
			item: { ...film, kind },
			matches: known
				.filter(({ its }) => its?.tmdbId === id)
				.map(({ hit }) => ({ provider: hit.provider, providerLabel: hit.provider, kind, slug: hit.slug }))
		});
	}

	async function handle(request: Request, clientIp: string): Promise<Response | null> {
		const url = new URL(request.url);
		const { pathname } = url;
		const reading = request.method === 'GET';

		if (reading && pathname === '/api/feeds') {
			const answer = await media.handle(request, clientIp);
			if (!answer?.ok) return answer;
			const feeds = (await answer.json()) as Feed[];
			const items = await dress(feeds.flatMap((feed) => feed.items));
			let at = 0;
			return json(rows(feeds.map((feed) => ({ ...feed, items: items.slice(at, (at += feed.items.length)) }))));
		}
		if (reading && /^\/api\/feeds\/[^/]+\/[^/]+$/.test(pathname)) {
			const answer = await media.handle(request, clientIp);
			if (!answer?.ok) return answer;
			const page = (await answer.json()) as { items: Item[] };
			return json({ ...page, items: await dress(page.items) });
		}
		if (reading && pathname === '/api/search') return search(request, clientIp);
		const title = TITLE.exec(pathname);
		if (reading && title) {
			const ref: Ref = { provider: decodeURIComponent(title[1]!), kind: title[2] as Kind, slug: decodeURIComponent(title[3]!) };
			const code = title[5] && decodeURIComponent(title[5]);
			if (title[4]) return languages(await knowingOriginal(request, clientIp, ref), clientIp, ref);
			if (!code) return whole(request, clientIp, ref);
			if (title[6] === 'play') return play(await knowingOriginal(request, clientIp, ref), clientIp, ref, code);
			if (title[6] === 'players') return players(await knowingOriginal(request, clientIp, ref), clientIp, ref, code);
			return skips(request, clientIp, ref, code);
		}
		if (!tmdb) return media.handle(request, clientIp);
		const pictures = new RegExp(`^/api/artwork/${PART}/(movie|series)/${PART}$`).exec(pathname);
		if (pictures) {
			const [, provider, kind, slug] = pictures.map((part) => decodeURIComponent(part));
			return artwork(request, clientIp, { provider: provider!, kind: kind as Kind, slug: slug! });
		}
		const person = /^\/api\/person\/(\d+)$/.exec(pathname);
		if (reading && person) {
			const found = await tmdb.person(Number(person[1]));
			return found ? json(found) : json({ error: "TMDB doesn't know this person." }, 404);
		}
		const known = /^\/api\/tmdb\/(movie|series)\/(\d+)\/match$/.exec(pathname);
		if (reading && known) return match(request, clientIp, known[1] as Kind, Number(known[2]));
		return media.handle(request, clientIp);
	}

	return {
		async handle(request, clientIp) {
			try {
				return await handle(request, clientIp);
			} catch (cause) {
				if (request.signal.aborted) throw cause;
				return json({ error: cause instanceof Error ? cause.message : 'The film data did not load.' }, 502);
			}
		},
		async wall() {
			const pictures = await tmdb?.popular().catch(() => []);
			return pictures?.length ? pictures : ((await media.wall?.()) ?? []);
		},
		async close() {
			await writing;
			await tmdb?.save();
			await media.close?.();
		}
	};
}
