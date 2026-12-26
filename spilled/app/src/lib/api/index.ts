import { browser } from '$app/env';
import { QueryCache, type Query, type QueryOptions } from './query.svelte.ts';
import { request, type Fetch, type RequestOptions } from './request.ts';
import type {
	Account,
	AdminSettings,
	ArtworkChoice,
	ArtworkOptions,
	Capabilities,
	Discover,
	DownloadJob,
	Downloads,
	Feed,
	FeedPage,
	Kind,
	Language,
	Passkey,
	Peer,
	Person,
	Play,
	Profile,
	Provider,
	RemoteSession,
	SearchHit,
	Segment,
	Session,
	SourcePlayer,
	Status,
	Title,
	TmdbMatch,
	WallTitle,
	VaultFile
} from './types.ts';
import type { Watchable } from '../watchable.ts';

export { ApiError } from './request.ts';
export { Query } from './query.svelte.ts';
export type * from './types.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

export type TitleRef = { provider: string; kind: Kind; slug: string };

const enc = encodeURIComponent;
export const titlePath = ({ provider, kind, slug }: TitleRef) =>
	`/api/titles/${enc(provider)}/${kind}/${enc(slug)}`;

/** Everything the app reads, each with how long an answer stays good. */
class Reads {
	readonly cache: QueryCache;
	readonly #fetch: Fetch | undefined;

	constructor(cache: QueryCache, fetch?: Fetch) {
		this.cache = cache;
		this.#fetch = fetch;
	}

	#get<T>(path: string, options: QueryOptions): Query<T> {
		return this.cache.get<T>(path, { ...options, fetch: this.#fetch });
	}

	session = () => this.#get<Session>('/api/session', { maxAge: MINUTE, persist: true });
	status = () => this.#get<Status>('/api/status', { maxAge: MINUTE });
	providers = () => this.#get<Provider[]>('/api/providers', { maxAge: HOUR, persist: true });
	profiles = () => this.#get<Profile[]>('/api/profiles', { maxAge: MINUTE, persist: true });
	passkeys = () => this.#get<Passkey[]>('/api/passkey/credentials', {});
	feeds = () => this.#get<Feed[]>('/api/feeds', { maxAge: 5 * MINUTE, persist: true });
	feed = (provider: string, feed: string, page = 1) =>
		this.#get<FeedPage>(`/api/feeds/${enc(provider)}/${enc(feed)}?page=${page}`, {
			maxAge: 5 * MINUTE,
			persist: page === 1
		});
	discover = () => this.#get<Discover>('/api/discover', { maxAge: 5 * MINUTE, persist: true });
	/** Everything that can be played here, or `null` when the server doesn't tell. */
	watchable = () => this.#get<Watchable[] | null>('/watchable', { maxAge: MINUTE, persist: true });
	/** Pictures for behind the form where people sign in. */
	wall = () => this.#get<WallTitle[]>('/wall', { maxAge: HOUR });
	search = (q: string, provider?: string) =>
		this.#get<SearchHit[]>(
			`/api/search?q=${enc(q)}${provider ? `&provider=${enc(provider)}` : ''}`,
			{ maxAge: 5 * MINUTE }
		);
	title = (ref: TitleRef) =>
		// Whether it can be played changes when a file comes or goes.
		this.#get<Title>(titlePath(ref), { maxAge: MINUTE, persist: true });
	languages = (ref: TitleRef, season: number) =>
		this.#get<{ episodes: Record<string, Language[]> }>(
			`${titlePath(ref)}/languages?season=${season}`,
			{ maxAge: 30 * MINUTE, persist: true }
		);
	players = (ref: TitleRef, code: string) =>
		this.#get<{ players: SourcePlayer[] }>(`${titlePath(ref)}/${enc(code)}/players`, {
			maxAge: 2 * MINUTE
		});
	skips = (ref: TitleRef, code: string) =>
		this.#get<{ segments: Segment[] }>(`${titlePath(ref)}/${enc(code)}/skips`, {
			maxAge: 24 * HOUR,
			persist: true
		});
	tmdbMatch = (kind: Kind, id: string | number) =>
		this.#get<TmdbMatch>(`/api/tmdb/${kind}/${id}/match`, { maxAge: MINUTE, persist: true });
	person = (id: string | number) =>
		this.#get<Person>(`/api/person/${id}`, { maxAge: 24 * HOUR, persist: true });
	artwork = ({ provider, kind, slug }: TitleRef) =>
		this.#get<ArtworkOptions>(`/api/artwork/${enc(provider)}/${kind}/${enc(slug)}`, {
			maxAge: HOUR
		});
	downloads = () => this.#get<Downloads>('/api/downloads', {});
	files = () => this.#get<VaultFile[]>('/api/library', { maxAge: 30 * SECOND, persist: true });
	peers = () =>
		this.#get<{ network: string; peers: Peer[] }>('/api/node/peers', { maxAge: MINUTE });
	accounts = () => this.#get<Account[]>('/api/admin/accounts', {});
	adminSettings = () => this.#get<AdminSettings>('/api/admin/settings', {});
}

const shared = browser
	? new QueryCache((...args) => globalThis.fetch(...args), { disk: true })
	: undefined;

/**
 * The reads for a `load` function. In the browser they share one cache; on the
 * server each call gets its own, so one visitor's answers never reach another.
 */
export function reads(fetch?: Fetch): Reads {
	return new Reads(shared ?? new QueryCache(fetch!), fetch);
}

/** The tab's cache. Browser only. */
export function tabCache(): QueryCache {
	if (!shared) throw new Error('The tab cache only exists in the browser.');
	return shared;
}

function send<T = void>(method: string, path: string, body?: unknown, options?: RequestOptions) {
	return request<T>((...args) => globalThis.fetch(...args), path, { ...options, method, body });
}

export type PlayRequest = { lang?: string | null; skip?: readonly string[]; source?: string };

/** Everything the app changes, plus `play`, which must never be answered from a cache. */
export const actions = {
	login: (login: string, password: string) =>
		send<Account>('POST', '/api/login', { login, password }),
	logout: () => send('POST', '/api/logout', {}),
	setup: (login: string, password: string, displayName: string) =>
		send<Account>('POST', '/api/setup', { login, password, displayName }),
	changePassword: (password: string, current?: string) =>
		send('POST', '/api/account/password', { current, password }),

	removePasskey: (id: string) => send('DELETE', `/api/passkey/credentials/${enc(id)}`),

	createProfile: (name: string) => send<Profile>('POST', '/api/profiles', { name }),
	deleteProfile: (id: string) => send('DELETE', `/api/profiles/${enc(id)}`),

	play: (ref: TitleRef, code: string, { lang, skip, source }: PlayRequest, signal?: AbortSignal) => {
		const query = new URLSearchParams();
		if (source) query.set('source', source);
		else {
			if (lang) query.set('lang', lang);
			if (skip?.length) query.set('skip', skip.join(','));
		}
		const suffix = query.size ? `?${query}` : '';
		return send<Play>('GET', `${titlePath(ref)}/${enc(code)}/play${suffix}`, undefined, { signal });
	},

	chooseArtwork: ({ provider, kind, slug }: TitleRef, choice: ArtworkChoice) =>
		send('PUT', `/api/artwork/${enc(provider)}/${kind}/${enc(slug)}`, choice),

	startDownload: (ref: TitleRef, code: string, lang?: string | null) =>
		send<DownloadJob>('POST', '/api/downloads', { ...ref, code, lang: lang ?? undefined }),
	removeDownload: (id: string) => send('DELETE', `/api/downloads/${enc(id)}`),

	/** Every phone and screen of an account gets the same one, until someone asks for a fresh one. */
	pairRemote: (fresh = false) =>
		send<RemoteSession>('POST', `/api/remote/session${fresh ? '?fresh=1' : ''}`, {}),
	/** Whether a screen was listening. */
	remoteAction: (token: string, action: string) =>
		send<{ delivered: boolean } | undefined>('POST', '/api/remote/command', { token, kind: 'action', action }),

	createAccount: (account: {
		login: string;
		password: string;
		displayName?: string;
		owner: boolean;
	}) => send<Account>('POST', '/api/admin/accounts', account),
	updateAccount: (
		id: string,
		change: { password?: string; disabled?: boolean; owner?: boolean; displayName?: string }
	) => send('PATCH', `/api/admin/accounts/${enc(id)}`, change),
	deleteAccount: (id: string) => send('DELETE', `/api/admin/accounts/${enc(id)}`),
	saveSettings: (settings: {
		name: string;
		mode: 'public' | 'private';
		capabilities: Capabilities;
		publicUrl?: string | null;
		network?: string | null;
	}) => send('PUT', '/api/admin/settings', settings)
};
