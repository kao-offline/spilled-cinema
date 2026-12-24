import type { Backend } from './backend.ts';
import { spoken } from '../shared/languages.ts';

type ObjectValue = Record<string, unknown>;
type LegacyPlayer = {
	alias: string;
	provider: string;
	label: string;
	language?: string;
	sourcePageUrl?: string;
	embedUrl: string;
	subtitlesUrl?: string;
	streamUrl?: string;
	streamType?: 'hls' | 'mp4' | 'dash' | 'embed' | 'unknown';
	streamRefererUrl?: string;
	resolvedAt?: number;
};
type LegacyEpisode = {
	id: string;
	seasonNumber: number;
	episodeNumber: number | null;
	episodeCode: string | null;
	episodeTitle: string | null;
	players: LegacyPlayer[];
	selectedPlayerAlias: string;
	durationSeconds?: number;
};
type LegacyShow = {
	slug: string;
	title: string;
	altTitle?: string | null;
	description?: string | null;
	years?: string | null;
	mediaType?: 'movie' | 'serial';
	posterUrl?: string | null;
	backdropUrl?: string | null;
	availableSeasons?: number[];
	/** Episodes without players may still have some: only a part was looked up. */
	playersPending?: boolean;
	episodes: LegacyEpisode[];
};
/** Looking up the players of a whole series takes long, so only what is needed is asked for. */
type Scope = { players?: false; seasonNumber?: number; episodeCode?: string };
type LegacyItem = {
	title: string;
	slug: string;
	importSlug?: string;
	provider: string;
	mediaType: 'movie' | 'serial';
	posterUrl?: string | null;
	yearLabel?: string | null;
	year?: string | null;
	availableNow?: boolean;
	availability?: string;
	episode?: { episodeCode?: string | null; episodeTitle?: string | null };
	audioBuckets?: string[];
	anime?: boolean;
	genres?: string[];
};
type LegacyModule = {
	moduleId: string;
	displayName: string;
	status?: string;
	capabilities: {
		import?: boolean;
		player?: boolean;
		search?: boolean;
		feeds: { feedId: string; title: string; itemGranularity?: string }[];
	};
};
/** How many sources one request for a stream goes through. */
const TRIES = 4;
type LegacyAnswer = { response: Response; data: unknown };

const language = (value?: string | null) => {
	const label = value?.trim() || 'Default';
	return { id: label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), label };
};

function object(value: unknown): ObjectValue {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		throw new Error('The legacy server returned an invalid response.');
	}
	return value as ObjectValue;
}

function array(value: unknown): unknown[] {
	return Array.isArray(value) ? value : [];
}

function text(value: unknown, fallback = ''): string {
	return typeof value === 'string' ? value : fallback;
}

function number(value: unknown, fallback = 0): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function responseError(status: number, error: string, code?: string): Response {
	return Response.json({ error, ...(code ? { code } : {}) }, { status });
}

function notAvailable(path: string): Response {
	return responseError(501, `The legacy server does not support ${path}.`, 'not_available');
}

function kind(value: string | undefined): 'movie' | 'series' {
	return value === 'movie' ? 'movie' : 'series';
}

function legacyMediaType(value: string): 'movie' | 'serial' {
	return value === 'movie' ? 'movie' : 'serial';
}

function legacyPlayer(value: unknown): LegacyPlayer | undefined {
	const item = object(value);
	const alias = text(item.alias);
	const embedUrl = text(item.embedUrl);
	if (!alias || !embedUrl) return undefined;
	return {
		alias,
		provider: text(item.provider),
		label: text(item.label, alias),
		language: text(item.language) || undefined,
		sourcePageUrl: text(item.sourcePageUrl) || undefined,
		embedUrl,
		subtitlesUrl: text(item.subtitlesUrl) || undefined,
		streamUrl: text(item.streamUrl) || undefined,
		streamType: ['hls', 'mp4', 'dash', 'embed', 'unknown'].includes(text(item.streamType))
			? (text(item.streamType) as LegacyPlayer['streamType'])
			: undefined,
		streamRefererUrl: text(item.streamRefererUrl) || undefined,
		resolvedAt: number(item.resolvedAt) || undefined
	};
}

function legacyShow(value: unknown): LegacyShow {
	const item = object(value);
	const episodes = array(item.episodes).map((raw): LegacyEpisode | undefined => {
		const episode = object(raw);
		const id = text(episode.id);
		if (!id) return undefined;
		return {
			id,
			seasonNumber: number(episode.seasonNumber),
			episodeNumber:
				typeof episode.episodeNumber === 'number' ? episode.episodeNumber : null,
			episodeCode: text(episode.episodeCode) || null,
			episodeTitle: text(episode.episodeTitle) || null,
			players: array(episode.players)
				.map(legacyPlayer)
				.filter((player): player is LegacyPlayer => player !== undefined),
			selectedPlayerAlias: text(episode.selectedPlayerAlias),
			durationSeconds:
				typeof episode.durationSeconds === 'number' ? episode.durationSeconds : undefined
		};
	});
	const slug = text(item.slug);
	const title = text(item.title);
	if (!slug || !title) throw new Error('The legacy server returned an incomplete title.');
	return {
		slug,
		title,
		altTitle: text(item.altTitle) || null,
		description: text(item.description) || null,
		years: text(item.years) || null,
		mediaType: item.mediaType === 'movie' ? 'movie' : 'serial',
		posterUrl: text(item.posterUrl) || null,
		backdropUrl: text(item.backdropUrl) || null,
		availableSeasons: array(item.availableSeasons).filter(
			(season): season is number => typeof season === 'number'
		),
		playersPending: item.playersPending === true,
		episodes: episodes.filter((episode): episode is LegacyEpisode => episode !== undefined)
	};
}

function playable(item: LegacyItem): boolean {
	return item.availableNow === true && item.availability !== 'unavailable';
}

/** "The Riot - Revolta online seriál | bombuj" is the head of a web page. The names are in it. */
export function namesIn(title: string): { title: string; altTitle?: string } {
	const page = /^(.*?)\s+online\s+(?:seri[aá]l|film)\b.*$/i.exec(title);
	if (!page) return { title };
	const names = page[1]!;
	// "Blade Runner 2099 - Blade Runner 2099", or a name with a dash of its own.
	const parts = names.split(' - ');
	if (parts.length % 2) return { title: names };
	const [first, second] = [parts.slice(0, parts.length / 2), parts.slice(parts.length / 2)].map((some) => some.join(' - ').trim());
	return first === second || !second ? { title: first! } : { title: first!, altTitle: second };
}

function mapSearchHit(item: LegacyItem) {
	return {
		provider: item.provider,
		kind: kind(item.mediaType),
		slug: item.importSlug || item.slug,
		...namesIn(item.title),
		years: item.yearLabel || item.year || null,
		poster: item.posterUrl || null,
		playable: playable(item)
	};
}

function mapFeedItem(item: LegacyItem) {
	return {
		provider: item.provider,
		kind: kind(item.mediaType),
		slug: item.importSlug || item.slug,
		...namesIn(item.title),
		image: item.posterUrl || null,
		anime: item.anime ?? (item.genres?.length ? item.genres.some((genre) => /\banime\b/i.test(genre)) : undefined),
		code: item.episode?.episodeCode || undefined,
		note: item.episode?.episodeTitle || undefined,
		audio: array(item.audioBuckets).filter(
			(bucket): bucket is 'dubbing' | 'subtitles' =>
				bucket === 'dubbing' || bucket === 'subtitles'
		)
	};
}

function asLegacyItem(value: unknown): LegacyItem {
	const item = object(value);
	if (
		typeof item.title !== 'string' ||
		typeof item.slug !== 'string' ||
		typeof item.provider !== 'string'
	) {
		throw new Error('The legacy server returned an invalid title result.');
	}
	const episode = item.episode && typeof item.episode === 'object'
		? (item.episode as ObjectValue)
		: undefined;
	return {
		title: item.title,
		slug: item.slug,
		importSlug: text(item.importSlug) || undefined,
		provider: item.provider,
		mediaType: item.mediaType === 'movie' ? 'movie' : 'serial',
		posterUrl: text(item.posterUrl) || null,
		yearLabel: text(item.yearLabel) || null,
		year: text(item.year) || null,
		availableNow: item.availableNow === true,
		availability: text(item.availability),
		episode: episode
			? {
					episodeCode: text(episode.episodeCode) || null,
					episodeTitle: text(episode.episodeTitle) || null
				}
			: undefined,
		anime: typeof item.anime === 'boolean' ? item.anime : undefined,
		genres: array(item.genres).filter((genre): genre is string => typeof genre === 'string'),
		audioBuckets: array(item.audioBuckets).filter(
			(bucket): bucket is string => typeof bucket === 'string'
		)
	};
}

function feedItems(value: unknown) {
	const items = array(value).map(asLegacyItem).filter(playable).map(mapFeedItem);
	const seen = new Set<string>();
	return items.filter((item) => {
		const key = JSON.stringify([item.provider, item.kind, item.slug, item.code ?? '']);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/** Sources write "s1e1" and "s01e01". Saved positions need one name for an episode. */
function codeOf(episode: LegacyEpisode): string {
	const code = episode.episodeCode || episode.id;
	const [, s, e] = /^s(\d+)e(\d+)$/i.exec(code) ?? [];
	return s && e ? `s${s.padStart(2, '0')}e${e.padStart(2, '0')}` : code;
}

function findEpisode(show: LegacyShow, code: string): LegacyEpisode | undefined {
	return show.episodes.find(
		(episode) =>
			episode.episodeCode === code ||
			codeOf(episode) === code ||
			episode.id === code ||
			(code === 'movie' && episode.seasonNumber === 0)
	);
}

/** Imports put the source in front of its own names: "bombuj-matrix". */
const plainSlug = (provider: string, slug: string) =>
	slug.startsWith(`${provider}-`) ? slug.slice(provider.length + 1) : slug;

/** The app skips a source that failed by its host, so every answer has to name it the same. */
function hostOf(player: LegacyPlayer): string {
	try {
		return new URL(player.embedUrl).hostname.replace(/^www\./, '');
	} catch {
		// Keep the provider name for player URLs that are not absolute.
		return player.provider || 'source';
	}
}

/**
 * Sources that only offer a player of their own, to be shown as it is. Their addresses come
 * from a scraped page, so nothing but these hosts is ever put in a frame. `clean` ones play
 * in a sandbox, without pop-ups; the others refuse one and are never picked by themselves.
 */
const PAGES: { host: RegExp; page: 'clean' | 'ads'; resume?: string }[] = [
	{ host: /^player\.videasy\.(?:org|to|net)$/, page: 'clean', resume: 'progress' },
	{ host: /^vidlink\.pro$/, page: 'ads', resume: 'startAt' },
	{ host: /^vidnest\.fun$/, page: 'ads', resume: 'startAt' },
	{ host: /^vidsrc\.sh$/, page: 'ads' },
	{ host: /^vaplayer\.ru$/, page: 'ads' },
	{ host: /^(?:primewire\.pw|primesrc\.me)$/, page: 'ads' }
];
function pageOf(player: LegacyPlayer) {
	if (!player.embedUrl.startsWith('https://')) return undefined;
	const host = hostOf(player);
	return PAGES.find((page) => page.host.test(host));
}

/** "Filemoon" says more than the address it happens to use this month. */
function hostLabelOf(player: LegacyPlayer): string {
	const name = player.provider.trim();
	return /^[a-z][a-z0-9 .-]{2,}$/i.test(name) && !/^(unknown|other|custom|generic|embed|source)$/i.test(name)
		? name[0]!.toUpperCase() + name.slice(1)
		: hostOf(player);
}

/** What was chosen for one title also fits another whose source words it differently. */
function speaks(player: LegacyPlayer, wanted: string): boolean {
	const audio = spoken(wanted).audio;
	return audio !== undefined && spoken(player.language ?? '').audio === audio;
}

const WRITTEN: Record<string, string> = { cs: 'Czech', sk: 'Slovak', en: 'English' };
/** Named after the language its source promises. One that promises two has the first. */
function subtitlesOf(player: LegacyPlayer) {
	if (!player.subtitlesUrl) return [];
	const [lang] = spoken(player.language ?? '').subtitles;
	return [{
		label: (lang && WRITTEN[lang]) ?? 'Subtitles',
		url: `/api/subtitle-proxy?url=${encodeURIComponent(player.subtitlesUrl)}`,
		default: true
	}];
}

function mapPlayers(players: LegacyPlayer[]) {
	return players.map((player) => {
		const host = hostOf(player);
		return {
			id: player.alias,
			provider: player.provider,
			providerLabel: player.provider,
			host,
			hostLabel: hostLabelOf(player),
			language: language(player.language),
			subtitles: subtitlesOf(player),
			page: pageOf(player)?.page
		};
	});
}

function mapTitle(provider: string, kindValue: string, slug: string, show: LegacyShow, providerLabel: string) {
	const seasons = new Map<number, LegacyEpisode[]>();
	for (const episode of show.episodes) {
		const list = seasons.get(episode.seasonNumber) ?? [];
		list.push(episode);
		seasons.set(episode.seasonNumber, list);
	}
	return {
		provider,
		providerLabel,
		kind: kind(kindValue),
		// The name in its address, not the one the import gives it: saved titles go by it.
		slug,
		altTitle: show.altTitle,
		...namesIn(show.title),
		description: show.description,
		years: show.years,
		poster: show.posterUrl,
		seasons: [...seasons.entries()]
			.sort(([left], [right]) => left - right)
			.map(([seasonNumber, episodes]) => ({
				number: seasonNumber,
				episodes: episodes.map((episode) => ({
					code: codeOf(episode),
					number: episode.episodeNumber,
					title: episode.episodeTitle,
					language: episode.players[0]?.language || null,
					playable: show.playersPending || episode.players.length > 0
				}))
			})),
		alternatives: [],
		playable: show.episodes.some((episode) => show.playersPending || episode.players.length > 0)
	};
}

/** How long an answer about a title is used as it is, and how long while a new one comes. */
const FRESH = 5 * 60_000;
const USABLE = 24 * 60 * 60_000;
const MOST_KEPT = 400;

export function legacyBackend(origin: string, fetcher: typeof globalThis.fetch = globalThis.fetch): Backend {
	const base = new URL(origin);
	const imported = new Map<string, { at: number; promise: Promise<LegacyShow> }>();

	async function requestLegacy(
		path: string,
		method: string,
		request: Request,
		body?: unknown
	): Promise<LegacyAnswer> {
		const headers = new Headers({ accept: 'application/json' });
		const authorization = request.headers.get('authorization');
		if (authorization) headers.set('authorization', authorization);
		if (body !== undefined) headers.set('content-type', 'application/json');
		const response = await fetcher(new URL(path, base), {
			method,
			headers,
			...(body !== undefined ? { body: JSON.stringify(body) } : {}),
			signal: request.signal
		});
		const raw = await response.text();
		let data: unknown;
		try {
			data = raw ? JSON.parse(raw) : undefined;
		} catch {
			throw new Error('The legacy server returned a non-JSON API response.');
		}
		return { response, data };
	}

	async function modules(request: Request): Promise<LegacyModule[]> {
		const answer = await requestLegacy('/api/provider-modules', 'GET', request);
		if (!answer.response.ok) throw new Error(`Legacy provider discovery failed (${answer.response.status}).`);
		return array(object(answer.data).modules).map((raw) => {
			const item = object(raw);
			const capabilities = object(item.capabilities);
			return {
				moduleId: text(item.moduleId),
				displayName: text(item.displayName, text(item.moduleId)),
				status: text(item.status),
				capabilities: {
					import: capabilities.import === true,
					player: capabilities.player === true,
					search: capabilities.search === true,
					feeds: array(capabilities.feeds).map((entry) => {
						const feed = object(entry);
						return {
							feedId: text(feed.feedId),
							title: text(feed.title, text(feed.feedId)),
							itemGranularity: text(feed.itemGranularity)
						};
					})
				}
			};
		}).filter((module) => module.moduleId && module.status !== 'disabled');
	}

	async function loadShow(
		request: Request,
		provider: string,
		kindValue: string,
		slug: string,
		scope: Scope
	): Promise<LegacyShow> {
		// A film is one page, so it always comes whole.
		const part = kindValue === 'series' ? scope : undefined;
		const key = JSON.stringify([provider, kindValue, slug, part]);
		const prior = imported.get(key);
		const age = prior ? Date.now() - prior.at : Infinity;
		if (prior && age < FRESH) return prior.promise;
		// Someone else may wait for this too, so it goes on when the visitor leaves.
		const lasting = new Request(request.url, { headers: request.headers });
		const promise = requestLegacy('/api/provider-import', 'POST', lasting, {
			moduleId: provider,
			slug,
			mediaType: legacyMediaType(kindValue),
			...(part ? { scope: part } : {})
		}).then((answer) => {
			if (!answer.response.ok) {
				throw new Error(`Legacy provider import failed (${answer.response.status}).`);
			}
			return legacyShow(object(answer.data).show);
		});
		const next = { at: Date.now(), promise };
		imported.delete(key);
		if (imported.size >= MOST_KEPT) imported.delete(imported.keys().next().value!);
		imported.set(key, next);
		promise.catch(() => {
			if (imported.get(key) !== next) return;
			if (prior && age < USABLE) imported.set(key, prior);
			else imported.delete(key);
		});
		// An episode list hardly changes: show the last one while the new one comes.
		return part?.players === false && prior && age < USABLE ? prior.promise : promise;
	}
	/** One episode with its players. */
	async function loadEpisode(request: Request, provider: string, kindValue: string, slug: string, code: string) {
		const list = await loadShow(request, provider, kindValue, slug, { players: false });
		const listed = findEpisode(list, code);
		if (!listed || !list.playersPending) return { show: list, episode: listed };
		const show = await loadShow(request, provider, kindValue, slug, {
			seasonNumber: listed.seasonNumber,
			...(listed.episodeCode ? { episodeCode: listed.episodeCode } : {})
		});
		return { show, episode: findEpisode(show, code) };
	}

	async function handle(request: Request): Promise<Response | null> {
		const url = new URL(request.url);
		const path = url.pathname;

		if (path === '/api/session' && request.method === 'GET') {
			const status = await requestLegacy('/api/status', 'GET', request);
			const statusObject = status.data && typeof status.data === 'object'
				? (status.data as ObjectValue)
				: {};
			return Response.json({
				setup: false,
				account: null,
				mode: 'public',
				guest: true,
				capabilities: { search: true, stream: true, library: true, relay: false },
				nodeName: text(statusObject.nodeName, 'Local Spilled Server')
			});
		}

		if (path === '/api/status' && request.method === 'GET') {
			const answer = await requestLegacy('/api/status', 'GET', request);
			if (!answer.response.ok) return Response.json(answer.data, { status: answer.response.status });
			const value = object(answer.data);
			return Response.json({
				service: text(value.service, 'Spilled Cinema'),
				version: text(value.version, 'legacy'),
				nodeName: text(value.nodeName, 'Local Spilled Server'),
				mode: value.mode === 'private' ? 'private' : 'public',
				publicUrl: text(value.publicUrl) || null,
				tunnelError: text(value.tunnelError) || null
			});
		}

		if (path === '/api/providers' && request.method === 'GET') {
			const list = await modules(request);
			return Response.json(list.map((module) => ({
				id: module.moduleId,
				label: module.displayName,
				// These sources cannot enumerate their complete playable catalogue. Omitting
				// the flag keeps /watchable from treating a recent feed as that catalogue.
				...(module.capabilities.import && module.capabilities.player ? {} : { playable: false }),
				feeds: module.capabilities.feeds.map((feed) => ({ id: feed.feedId, title: feed.title }))
			})));
		}

		if (path === '/api/feeds' && request.method === 'GET') {
			const list = await modules(request);
			const result = await Promise.allSettled(
				list.flatMap((module) =>
					module.capabilities.feeds.map(async (feed) => {
						const answer = await requestLegacy('/api/provider-feed', 'POST', request, {
							moduleId: module.moduleId,
							feedId: feed.feedId,
							cursor: null,
							limit: 24
						});
						if (!answer.response.ok) {
							throw new Error(`Legacy feed ${module.moduleId}/${feed.feedId} failed (${answer.response.status}).`);
						}
						const data = object(answer.data);
						const items = feedItems(data.items);
						return {
							id: `${module.moduleId}:${feed.feedId}`,
							title: `${module.displayName} · ${feed.title}`,
							wide: feed.itemGranularity === 'episode',
							items
						};
					})
				)
			);
			const feeds = result.flatMap((entry) => entry.status === 'fulfilled' ? [entry.value] : []);
			const failure = result.find((entry) => entry.status === 'rejected');
			if (!feeds.length && failure?.status === 'rejected') throw failure.reason;
			return Response.json(feeds.filter((feed) => feed.items.length > 0));
		}

		const feedMatch = path.match(/^\/api\/feeds\/([^/]+)\/([^/]+)$/);
		if (feedMatch && request.method === 'GET') {
			const provider = decodeURIComponent(feedMatch[1]!);
			const feedId = decodeURIComponent(feedMatch[2]!);
			const page = Math.max(1, number(Number(url.searchParams.get('page')), 1));
			const answer = await requestLegacy('/api/provider-feed', 'POST', request, {
				moduleId: provider,
				feedId,
				cursor: page > 1 ? String(page - 1) : null,
				limit: 24
			});
			if (!answer.response.ok) return Response.json(answer.data, { status: answer.response.status });
			const data = object(answer.data);
			const cursor = text(data.continueCursor);
			return Response.json({
				items: feedItems(data.items),
				next: cursor ? number(Number(cursor)) + 1 : null
			});
		}

		if (path === '/api/discover' && request.method === 'GET') {
			return Response.json({ enabled: false, rails: [] });
		}

		if (path === '/api/search' && request.method === 'GET') {
			const query = url.searchParams.get('q')?.trim() ?? '';
			if (query.length < 2) return Response.json([]);
			const provider = url.searchParams.get('provider');
			const search = async (moduleId: string) => {
				const answer = await requestLegacy('/api/provider-search', 'POST', request, { moduleId, query });
				if (!answer.response.ok) {
					throw new Error(`Legacy search ${moduleId} failed (${answer.response.status}).`);
				}
				return array(object(answer.data).results).map(asLegacyItem).filter(playable).map(mapSearchHit);
			};
			if (provider) return Response.json(await search(provider));
			// Legacy /api/search uses a different, availability-free result shape.
			// Query the provider APIs so global search applies the same playable filter.
			const list = (await modules(request)).filter((module) =>
				module.capabilities.search && module.capabilities.import && module.capabilities.player
			);
			const answers = await Promise.allSettled(list.map((module) => search(module.moduleId)));
			const results = answers.flatMap((answer) => answer.status === 'fulfilled' ? [answer.value] : []);
			const failure = answers.find((answer) => answer.status === 'rejected');
			if (!results.length && failure?.status === 'rejected') throw failure.reason;
			return Response.json(results.flat());
		}

		const languagesMatch = path.match(
			/^\/api\/titles\/([^/]+)\/(movie|series)\/([^/]+)\/languages$/
		);
		if (languagesMatch && request.method === 'GET') {
			const provider = decodeURIComponent(languagesMatch[1]!);
			const kindValue = languagesMatch[2]!;
			const slug = plainSlug(provider, decodeURIComponent(languagesMatch[3]!));
			const seasonParam = url.searchParams.get('season');
			const season = seasonParam === null ? undefined : Number(seasonParam);
			const show = await loadShow(
				request,
				provider,
				kindValue,
				slug,
				season !== undefined && Number.isFinite(season) ? { seasonNumber: season } : {}
			);
			const episodes: Record<string, ReturnType<typeof language>[]> = {};
			for (const episode of show.episodes) {
				if (season !== undefined && Number.isFinite(season) && episode.seasonNumber !== season) continue;
				const code = codeOf(episode);
				episodes[code] = [...new Map(
					episode.players.map((player) => {
						const item = language(player.language);
						return [item.id, item] as const;
					})
				).values()];
			}
			return Response.json({ episodes });
		}

		const titleMatch = path.match(/^\/api\/titles\/([^/]+)\/(movie|series)\/([^/]+)(?:\/([^/]+)\/([^/]+))?$/);
		if (titleMatch && request.method === 'GET') {
			const provider = decodeURIComponent(titleMatch[1]!);
			const kindValue = titleMatch[2]!;
			const slug = plainSlug(provider, decodeURIComponent(titleMatch[3]!));
			const code = titleMatch[4] ? decodeURIComponent(titleMatch[4]) : undefined;
			const operation = titleMatch[5];
			if (!code) {
				const show = await loadShow(request, provider, kindValue, slug, { players: false });
				const providers = await modules(request);
				const label = providers.find((item) => item.moduleId === provider)?.displayName ?? provider;
				return Response.json(mapTitle(provider, kindValue, slug, show, label));
			}
			const { show, episode } = await loadEpisode(request, provider, kindValue, slug, code);
			if (!episode) return responseError(404, 'This episode is not available.');
			if (operation === 'players') {
				return Response.json({ players: mapPlayers(episode.players) });
			}
			if (operation === 'skips') return Response.json({ segments: [] });
			if (operation === 'play') {
				const skipped = new Set((url.searchParams.get('skip') ?? '').split(',').filter(Boolean));
				const requestedSource = url.searchParams.get('source');
				const requestedLanguage = url.searchParams.get('lang');
				const left = episode.players.filter(
					(player) => !skipped.has(player.alias) && !skipped.has(hostOf(player))
				);
				let candidates = left;
				if (requestedSource) candidates = episode.players.filter((player) => player.alias === requestedSource);
				else if (requestedLanguage) {
					const exact = left.filter((player) => language(player.language).id === requestedLanguage);
					candidates = exact.length ? exact : left.filter((player) => speaks(player, requestedLanguage));
				}
				let failure = responseError(422, 'No playable source matches the selected language.');
				const languages = [...new Map(episode.players.map((player) => {
					const item = language(player.language);
					return [item.id, item] as const;
				})).values()];
				// A source that gives no stream is no reason to stop: the next one may.
				for (const selected of candidates.filter((player) => !pageOf(player)).slice(0, TRIES)) {
					const resolved = await requestLegacy('/api/player/playback-resolve', 'POST', request, {
						episodeId: episode.id,
						showTitle: show.title,
						episodeTitle: episode.episodeTitle,
						seasonNumber: episode.seasonNumber,
						episodeNumber: episode.episodeNumber,
						activePlayerAlias: selected.alias,
						players: (requestedSource ? episode.players : left).map((player) => ({
							alias: player.alias,
							provider: player.provider,
							label: player.label,
							language: player.language,
							sourcePageUrl: player.sourcePageUrl,
							embedUrl: player.embedUrl,
							subtitlesUrl: player.subtitlesUrl,
							streamUrl: player.streamUrl,
							streamType: player.streamType,
							streamRefererUrl: player.streamRefererUrl,
							resolvedAt: player.resolvedAt
						}))
					});
					if (!resolved.response.ok) {
						failure = Response.json(resolved.data, { status: resolved.response.status });
						continue;
					}
					const playback = object(resolved.data);
					const stream = text(playback.playbackUrl);
					if (!stream) {
						failure = responseError(502, 'The legacy server resolved no playable stream.');
						continue;
					}
					const streamType = text(playback.streamType);
					if (streamType === 'embed' || streamType === 'dash' || streamType === 'unknown') {
						failure = responseError(422, `The selected source returned an unsupported stream type (${streamType}).`);
						continue;
					}
					return Response.json({
						id: selected.alias,
						stream,
						kind: streamType === 'hls' ? 'hls' : 'file',
						host: hostOf(selected),
						hostLabel: hostLabelOf(selected),
						language: language(selected.language),
						languages,
						subtitles: subtitlesOf(selected)
					});
				}
				const own = candidates.find((player) => requestedSource ? pageOf(player) : pageOf(player)?.page === 'clean');
				if (own) {
					const { page, resume } = pageOf(own)!;
					return Response.json({
						id: own.alias,
						stream: own.embedUrl,
						kind: 'page',
						page,
						resume,
						host: hostOf(own),
						hostLabel: hostLabelOf(own),
						language: language(own.language),
						languages,
						subtitles: []
					});
				}
				return failure;
			}
		}

		if (path === '/api/image' || path.startsWith('/api/download-full/') || path === '/api/subtitle-proxy' || path.startsWith('/media/')) {
			if (path === '/api/image' && !['GET', 'HEAD'].includes(request.method)) {
				return responseError(405, 'Method not allowed.');
			}
			const headers = new Headers(request.headers);
			for (const name of ['connection', 'host', 'origin', 'transfer-encoding', 'upgrade']) headers.delete(name);
			const target = path === '/api/image' ? '/api/download-full/browser-file' : path;
			const response = await fetcher(new URL(`${target}${url.search}`, base), {
				method: request.method,
				headers,
				body: request.body,
				signal: request.signal,
				...(request.body ? { duplex: 'half' } : {})
			} as RequestInit);
			if (path !== '/api/image' || !response.ok) return response;
			if (!/^image\/(?:jpeg|png|gif|webp|avif)(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
				await response.body?.cancel();
				return responseError(502, 'The image source did not return a supported image.');
			}
			const imageHeaders = new Headers(response.headers);
			imageHeaders.delete('content-disposition');
			imageHeaders.set('x-content-type-options', 'nosniff');
			return new Response(response.body, { status: response.status, headers: imageHeaders });
		}

		if (path.startsWith('/api/')) return notAvailable(path);
		if (path.startsWith('/health/')) {
			return fetcher(new URL(`/v2/health/${path.slice('/health/'.length)}${url.search}`, base), {
				method: request.method,
				signal: request.signal
			});
		}
		return null;
	}

	return {
		async handle(request) {
			try {
				return await handle(request);
			} catch (cause) {
				if (request.signal.aborted) throw cause;
				return responseError(502, cause instanceof Error ? cause.message : 'The legacy server request failed.');
			}
		},
		wall: async () => []
	};
}
