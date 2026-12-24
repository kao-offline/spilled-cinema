import { randomBytes } from 'node:crypto';
import { wallOf, type Backend } from '../server/backend.ts';
import { fold } from '../src/lib/api/format.ts';
import type {
	Account,
	DownloadJob,
	Language,
	LibraryItem,
	Passkey,
	Play,
	ProfileState,
	Progress,
	Provider,
	SourcePlayer
} from '../src/lib/api/types.ts';
import { ENTRIES, findEntry, makeData, type ArtBase } from './data.ts';
import { ART_PATH, captions, download, image, playlist, segment } from './media.ts';

/**
 * A stand-in for `spilled/core` and `spilled/media`, with the same paths, JSON and status
 * codes. It remembers changes until it stops. Accounts are `owner` and `member`, both with
 * the password `fixture-pass`. Anybody can control it over `/api/fixture`, so it must
 * never face the internet.
 */
export type FixtureOptions = {
	mode?: 'public' | 'private';
	/** No accounts yet, as on a new server. */
	fresh?: boolean;
	art?: ArtBase;
};

/** Makes matching requests fail or wait, for tests. */
type Rule = { path: string; method?: string; status?: number; delay?: number; times?: number };
type User = Account & { password: string };
type Profile = { id: string; name: string; color: string; account: string };
type Input = Record<string, unknown>;

type World = {
	users: User[];
	profiles: Profile[];
	states: Map<string, ProfileState>;
	/** Cookie to account. */
	sessions: Map<string, string>;
	passkeys: (Passkey & { account: string })[];
	jobs: DownloadJob[];
	rules: Rule[];
	/** `false` for a server that has nothing to watch from. */
	sources: boolean;
	/** A server that only has files, and says of each title whether it can be played. */
	own: boolean;
	providerTabs: boolean;
	seen: { method: string; path: string; body?: unknown }[];
};

type Call = {
	request: Request;
	method: string;
	/** Parts of the path after `/api/`. */
	path: string[];
	query: URLSearchParams;
	input: Input;
	viewer: User | undefined;
};

const START = 1_760_000_000_000;
const CAPABILITIES = { search: true, stream: true, library: false, relay: false };
const CZECH: Language = { id: 'cs-dub', label: 'Czech dubbing' };
const ENGLISH: Language = { id: 'en-sub', label: 'English with subtitles' };

const problem = (status: number, error: string, more: object = {}) =>
	Response.json({ error, ...more }, { status });
const empty = (headers?: HeadersInit) => new Response(null, { status: 204, headers });
const signInFirst = () => problem(401, 'Sign in to continue.', { login: true });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const publicAccount = ({ password: _, ...account }: User): Account => account;

export function fixtureBackend(options: FixtureOptions = {}): Backend {
	const { env } = process;
	const mode = options.mode ?? (env.SPILLED_FIXTURE_MODE === 'private' ? 'private' : 'public');
	const fresh = options.fresh ?? env.SPILLED_FIXTURE_FRESH === '1';
	const local = env.SPILLED_FIXTURE_ART !== 'tmdb';
	const data = makeData(options.art ?? (local ? '/api/fixture' : 'https://image.tmdb.org'));

	const newWorld = (): World => {
		const users = fresh ? [] : [newUser('owner', 'Olga', 'owner'), newUser('member', 'Milan', 'member')];
		const profiles = users.map(newProfile);
		return {
			users,
			profiles,
			states: new Map(profiles.map((p) => [p.id, startState()])),
			sessions: new Map(),
			passkeys: [],
			jobs: [],
			rules: [],
			sources: true,
			own: false,
			providerTabs: false,
			seen: []
		};
	};

	function startState(): ProfileState {
		const list = [0, 3, 6, 4, 9].map((n, i) => data.saved(ENTRIES[n]!, START - i * 1000));
		list[1]!.favorite = true;
		const { provider, slug, tmdbId, title, backdrop } = list[0]!;
		const progress: Progress = {
			provider,
			kind: 'series',
			slug,
			tmdbId,
			code: 's01e03',
			title,
			poster: backdrop,
			label: 'S1 E3',
			episode: 'Chapter 3',
			t: 40,
			d: 120,
			at: START
		};
		return { progress: { [`${provider}:series:${slug}/s01e03`]: progress }, list };
	}

	let world = newWorld();

	/** Paths that answer without a session. */
	async function open(call: Call): Promise<Response | undefined> {
		const { request, path, input, viewer } = call;
		switch (path[0]) {
			case 'session':
				return Response.json({
					setup: world.users.length === 0,
					account: viewer ? publicAccount(viewer) : null,
					mode,
					guest: mode === 'public' && !viewer && world.users.length > 0,
					capabilities: CAPABILITIES,
					nodeName: 'Fixture',
					network: 'fixture'
				});
			case 'status':
				return Response.json({
					service: 'spilled-server',
					version: '0.0.0',
					nodeName: 'Fixture',
					mode,
					publicUrl: null,
					tunnelError: null
				});
			case 'setup': {
				if (world.users.length) return problem(409, 'This server is already set up.');
				const user = newUser(String(input.login), String(input.displayName), 'owner');
				user.password = String(input.password);
				const profile = newProfile(user);
				world.users.push(user);
				world.profiles.push(profile);
				world.states.set(profile.id, { progress: {}, list: [] });
				return startSession(user, request);
			}
			case 'login': {
				const user = world.users.find((u) => u.login === input.login && u.password === input.password);
				return user ? startSession(user, request) : problem(401, 'Invalid username or password.');
			}
			case 'logout':
				world.sessions.delete(sessionToken(request) ?? '');
				return empty({ 'set-cookie': 'spilled_session=; Path=/; Max-Age=0' });
			case 'passkey':
				return passkey(call);
		}
		return undefined;
	}

	/** Paths a guest of a public server may use too. */
	async function browse(call: Call): Promise<Response | undefined> {
		const { path, query } = call;
		if (!world.sources) {
			if (['providers', 'feeds', 'search', 'library'].includes(path[0]!)) return Response.json([]);
			if (path[0] === 'titles') return problem(404, 'That title is not on this server any more.');
		}
		if (world.own && path[0] === 'titles' && path[1] === 'archive') {
			return problem(404, 'That title is not on this server any more.');
		}
		switch (path[0]) {
			case 'providers':
				if (world.providerTabs) return Response.json([
					{ id: 'svetserialu', label: 'SvetSerialu', feeds: [{ id: 'new-episodes', title: 'New episodes' }, { id: 'subtitled-episodes', title: 'Subtitled episodes' }] },
					{ id: 'bombuj', label: 'Bombuj', feeds: [{ id: 'latest-movies', title: 'Films' }, { id: 'latest-series', title: 'Series' }] },
					{ id: 'vidking', label: 'VidKing' }
				] satisfies Provider[]);
				if (world.own) {
					return Response.json([
						{ id: 'files', label: 'My files', playable: true },
						{ id: 'tmdb', label: 'TMDB', playable: false }
					] satisfies Provider[]);
				}
				return Response.json([
					{
						id: 'files',
						label: 'My files',
						feeds: [
							{ id: 'new-episodes', title: 'All new episodes' },
							{ id: 'new-series', title: 'New series' }
						]
					},
					{
						id: 'archive',
						label: 'Archive',
						feeds: [
							{ id: 'latest-movies', title: 'Movies' },
							{ id: 'latest-series', title: 'Series' }
						]
					},
					// Knows about titles. Whether one plays depends on the files here.
					{ id: 'tmdb', label: 'TMDB', playable: false }
				] satisfies Provider[]);
			case 'feeds': {
				const [, provider] = path;
				const page = Number(query.get('page') ?? 1);
				if (world.providerTabs && provider) {
					const source = provider === 'svetserialu' ? 'files' : 'archive';
					const kind = path[2] === 'latest-movies' ? 'movie' : 'series';
					const result = data.feedPage(source, page);
					return Response.json({ ...result, items: result.items.filter((item) => item.kind === kind).map((item) => ({ ...item, provider })) });
				}
				return Response.json(provider ? data.feedPage(provider, page) : data.feeds);
			}
			case 'discover': {
				if (!world.own) return Response.json(data.discover);
				const rails = data.discover.rails.map((rail) => ({
					...rail,
					items: rail.items.map((item) => ({ ...item, playable: item.tmdbId % 2 === 0 }))
				}));
				return Response.json({ enabled: true, rails });
			}
			case 'search': {
				const q = fold(query.get('q') ?? '');
				const provider = query.get('provider');
				const hits = ENTRIES.filter(
					(e) => fold(e.title).includes(q) && (!provider || e.provider === provider)
				);
				return Response.json(
					hits.slice(0, 30).map((e) => ({ ...data.hit(e), ...(world.own && { playable: e.provider === 'files' }) }))
				);
			}
			case 'titles':
				return title(call);
			case 'tmdb': {
				const entry = ENTRIES.find((e) => 1000 + e.n === Number(path[2]) && e.kind === path[1]);
				if (!entry) return problem(404, 'TMDB does not know that title.');
				const { n, provider, kind, slug } = entry;
				// Every seventh title is on none of the sources.
				const matches = n % 7 === 6 || !world.sources ? [] : [{ provider, providerLabel: provider, kind, slug }];
				return Response.json({ item: data.tmdb(entry), matches });
			}
			case 'person':
				return Response.json(data.person(Number(path[1])));
			case 'stream': {
				const track = query.get('fixture') === 'cs' ? 'cs' : 'en';
				return path[1] ? segment(track) : playlist(track, query.get('host') ?? '');
			}
			case 'subtitles':
				return captions(query.get('fixture') ?? 'en');
			case 'image': {
				const [, size = 'w342', kind = 'poster'] = query.get('url')?.match(ART_PATH) ?? [];
				return image(kind, size);
			}
			case 'library':
				return Response.json([
					{ id: 'file-1', title: 'Fixture film', captions: true },
					{ id: 'file-2', title: 'Second film', captions: false }
				]);
			case 'node':
				return Response.json({ network: 'fixture', peers: [] });
		}
		return undefined;
	}

	/** Paths that need an account. */
	async function personal(call: Call, viewer: User): Promise<Response | undefined> {
		const { method, path, input } = call;
		switch (path[0]) {
			case 'account':
				if (viewer.password !== input.current) return problem(403, 'The current password is wrong.');
				viewer.password = String(input.password);
				return empty();
			case 'profiles':
				return profile(call, viewer);
			case 'artwork': {
				if (method === 'PUT') return empty();
				const choices = (url: (n: number) => string) =>
					[1, 2, 3, 4].map((n) => ({ thumb: url(n), url: url(n), language: 'cs' }));
				return Response.json({
					posters: choices(data.poster),
					backdrops: choices(data.wide),
					logos: choices(data.wide)
				});
			}
			case 'downloads':
				return downloads(call);
			case 'admin':
				if (viewer.role !== 'owner') return problem(403, 'Only the node owner can do this.');
				if (method !== 'GET') return empty();
				if (path[1] === 'accounts') return Response.json(world.users.map(publicAccount));
				return Response.json({
					name: 'Fixture',
					mode,
					capabilities: CAPABILITIES,
					publicUrl: null,
					network: 'fixture'
				});
			case 'remote':
				if (path[1] === 'command') return Response.json({ delivered: true });
				if (path[1] === 'events') {
					return new Response('retry: 60000\n\n', { headers: { 'content-type': 'text/event-stream' } });
				}
				if (path[1] === 'watch') {
					const state = { title: 'Silent Harbour', episode: 'S1 E3', playing: true, time: 40, duration: 90 };
					return new Response(`event: state\ndata: ${JSON.stringify(state)}\n\n`, {
						headers: { 'content-type': 'text/event-stream' }
					});
				}
				if (path[1] === 'qr.svg') return new Response(CODE, { headers: { 'content-type': 'image/svg+xml' } });
				return Response.json({
					token: 'fixture',
					url: 'http://localhost/remote?token=fixture',
					lan: true
				});
		}
		return undefined;
	}

	function title({ path, query }: Call): Response {
		const [, provider = '', kind = '', slug = '', code, action] = path;
		const entry = findEntry(provider, kind, slug);
		if (!entry) return problem(404, 'That title is not on this server any more.');
		const own = provider === 'tmdb' ? data.known(entry) : undefined;
		if (!code) return Response.json(own ?? data.title(entry));
		if (code === 'languages') {
			const season = Number(query.get('season') ?? 1);
			const episodes = data.title(entry).seasons.find((s) => s.number === season)?.episodes ?? [];
			return Response.json({
				episodes: Object.fromEntries(episodes.map((e) => [e.code, languagesOf(kind)]))
			});
		}
		if (own && (action === 'play' || action === 'players')) {
			const found = own.seasons.flatMap((s) => s.episodes).find((e) => e.code === code);
			if (!found?.playable) return notAvailable("This isn't in your files.");
			if (action === 'play') return Response.json(FILE);
		}
		const players = playersOf(provider, kind);
		if (action === 'players') return Response.json({ players });
		if (action === 'skips') {
			const segments = [
				{ start: 0, end: 12, type: 'recap' },
				{ start: 14, end: 30, type: 'intro' },
				{ start: 110, end: null, type: 'credits' }
			];
			return Response.json({ segments: kind === 'movie' ? [] : segments });
		}
		if (action !== 'play') return problem(404, 'Not found.');

		const source = query.get('source');
		const lang = query.get('lang');
		const skip = (query.get('skip') ?? '').split(',');
		const player = players.find((p) =>
			source ? p.id === source : (!lang || p.language.id === lang) && !skip.includes(p.host)
		);
		if (!player) return problem(502, 'None of the sources is working right now.');
		const { id, host, hostLabel, language, subtitles } = player;
		return Response.json({
			id,
			stream: `/api/stream?fixture=${language === CZECH ? 'cs' : 'en'}&host=${host}`,
			kind: 'hls',
			host,
			hostLabel,
			language,
			languages: languagesOf(kind),
			subtitles
		});
	}

	function downloads({ method, path, input }: Call): Response {
		if (method === 'POST') {
			if (input.provider === 'tmdb') return notAvailable("Downloading to the server isn't available.");
			const job: DownloadJob = {
				id: `job-${world.jobs.length + 1}`,
				name: `${input.slug} ${input.code}`,
				state: 'running',
				progress: 0.1,
				file: 'fixture.mp4',
				created: START / 1000
			};
			world.jobs.unshift(job);
			return Response.json(job, { status: 201 });
		}
		if (method === 'DELETE') {
			world.jobs = world.jobs.filter((j) => j.id !== path[1]);
			return empty();
		}
		// Every look moves a job along.
		for (const job of world.jobs) {
			job.progress = Math.min(1, (job.progress ?? 0) + 0.3);
			if (job.progress === 1) Object.assign(job, { state: 'done', fileId: 'file-1' });
		}
		return Response.json({ ffmpeg: true, jobs: world.jobs });
	}

	function profile({ method, path, input }: Call, viewer: User): Response {
		const mine = world.profiles.filter((p) => p.account === viewer.id);
		const [, id, what] = path;
		if (!id) {
			if (method === 'GET') return Response.json(mine);
			const made = { ...newProfile(viewer), id: `profile-${world.profiles.length + 1}`, name: String(input.name) };
			world.profiles.push(made);
			world.states.set(made.id, { progress: {}, list: [] });
			return Response.json(made, { status: 201 });
		}
		const state = mine.some((p) => p.id === id) ? world.states.get(id) : undefined;
		if (!state) return problem(404, 'There is no such profile.');
		if (method === 'DELETE') {
			world.profiles = world.profiles.filter((p) => p.id !== id);
			return empty();
		}
		if (what === 'state') return Response.json(state);
		if (what === 'progress') {
			for (const [key, next] of Object.entries(input as Record<string, Progress>)) {
				if ((state.progress[key]?.at ?? 0) <= next.at) state.progress[key] = next;
			}
			return empty();
		}
		if (method === 'PUT') {
			state.list = input as unknown as LibraryItem[];
			return empty();
		}
		const set = (input.set ?? []) as LibraryItem[];
		const remove = (input.remove ?? []) as LibraryItem[];
		const kept = state.list.filter((item) => !remove.some((gone) => sameItem(item, gone)));
		state.list = [
			...set.filter((item) => !kept.some((k) => sameItem(k, item))),
			...kept.map((item) => ({ ...item, ...set.find((s) => sameItem(item, s)) }))
		];
		return empty();
	}

	/** Checks the shape of the browser's answer, not the signature: that is core's job. */
	function passkey({ request, method, path, input, viewer }: Call): Response {
		const rpId = new URL(request.url).hostname;
		const challenge = randomBytes(32).toString('base64url');
		const type = () => {
			const text = Buffer.from(String(input.clientDataJSON), 'base64url').toString();
			return (JSON.parse(text) as { type: string }).type;
		};
		if (path[1] === 'login') {
			if (path[2] === 'options') return Response.json({ challenge, rpId, allow: [] });
			const owner = world.passkeys.find((p) => p.id === input.id)?.account;
			const user = world.users.find((u) => u.id === owner);
			return user && type() === 'webauthn.get' && input.signature && input.authenticatorData
				? startSession(user, request)
				: problem(401, "This passkey isn't registered on this server.");
		}
		if (!viewer) return problem(401, 'Sign in first.');
		if (path[1] === 'credentials') {
			const mine = world.passkeys.filter((p) => p.account === viewer.id);
			if (method === 'GET') {
				return Response.json(mine.map(({ id, label, created }) => ({ id, label, created })));
			}
			if (!mine.some((p) => p.id === path[2])) return problem(404, 'Unknown passkey.');
			world.passkeys = world.passkeys.filter((p) => p.id !== path[2]);
			return empty();
		}
		if (path[2] === 'options') {
			return Response.json({
				challenge,
				rpId,
				rpName: 'Fixture',
				userId: Buffer.from(viewer.id).toString('base64url'),
				userName: viewer.login,
				displayName: viewer.displayName,
				exclude: []
			});
		}
		if (type() !== 'webauthn.create' || !input.attestationObject) {
			return problem(400, 'Unreadable passkey.');
		}
		world.passkeys.push({
			id: String(input.id),
			label: String(input.label),
			created: START / 1000,
			account: viewer.id
		});
		return empty();
	}

	function startSession(user: User, request: Request): Response {
		const token = randomBytes(16).toString('hex');
		world.sessions.set(token, user.id);
		const secure = request.url.startsWith('https:') ? '; Secure' : '';
		const cookie = `spilled_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}`;
		return Response.json(publicAccount(user), { headers: { 'set-cookie': cookie } });
	}

	async function control(request: Request, action: string): Promise<Response> {
		if (action === 'reset') world = newWorld();
		else if (action === 'rule') world.rules.push((await request.json()) as Rule);
		else if (action === 'no-sources') world.sources = false;
		else if (action === 'own-files') world.own = true;
		else if (action === 'provider-tabs') world.providerTabs = true;
		else if (action === 'seen') return Response.json(world.seen);
		else return problem(404, 'Not found.');
		return empty();
	}

	async function applyRules(where: string, method: string): Promise<Response | undefined> {
		const rule = world.rules.find((r) => where.includes(r.path) && (!r.method || r.method === method));
		if (!rule) return undefined;
		if (rule.times !== undefined && --rule.times <= 0) world.rules.splice(world.rules.indexOf(rule), 1);
		if (rule.delay) await wait(rule.delay);
		return rule.status ? problem(rule.status, 'The fixture was told to fail.') : undefined;
	}

	return {
		wall: () => wallOf(Response.json(data.discover)),
		async handle(request) {
			const { method } = request;
			const { pathname, search, searchParams: query } = new URL(request.url);
			if (pathname.startsWith('/health/')) return Response.json({ status: 'alive' });
			if (pathname.startsWith('/api/fixture/')) {
				const [, size, kind] = pathname.match(ART_PATH) ?? [];
				return size && kind ? image(kind, size) : control(request, pathname.slice(13));
			}

			const raw = method === 'GET' || method === 'HEAD' ? '' : await request.text();
			const body = raw ? (JSON.parse(raw) as Input) : undefined;
			world.seen.push({ method, path: pathname + search, body });
			const ruled = await applyRules(pathname + search, method);
			if (ruled) return ruled;

			const account = world.sessions.get(sessionToken(request) ?? '');
			const viewer = world.users.find((u) => u.id === account);
			const path = pathname.split('/').filter(Boolean).slice(1).map(decodeURIComponent);
			const call: Call = { request, method, path, query, input: body ?? {}, viewer };
			const isFile = pathname.startsWith('/media/');

			const answer = isFile ? undefined : await open(call);
			if (answer) return answer;
			if (!world.users.length) return problem(401, 'Set up this server first.', { setup: true });
			if (!viewer && mode === 'private') return signInFirst();
			if (isFile) return path[1] === 'captions' ? captions('File') : download(request);
			return (
				(await browse(call)) ??
				(viewer ? await personal(call, viewer) : signInFirst()) ??
				problem(404, 'Not found.')
			);
		}
	};
}

const sessionToken = (request: Request) =>
	request.headers.get('cookie')?.match(/(?:^|; )spilled_session=([^;]+)/)?.[1];

const newUser = (login: string, displayName: string, role: 'owner' | 'member'): User => ({
	id: `account-${login}`,
	login,
	displayName,
	role,
	disabled: false,
	hasPassword: true,
	createdAt: START / 1000,
	password: 'fixture-pass'
});

const newProfile = (user: User): Profile => ({
	id: `profile-${user.login}`,
	name: user.displayName,
	color: '#d9f680',
	account: user.id
});

/** Looks like a code to scan. */
const CODE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><path d="${Array.from({ length: 441 }, (_, n) =>
	(n * n + 7 * n) % 5 < 2 ? `M${n % 21} ${Math.floor(n / 21)}h1v1h-1z` : ''
).join('')}"/></svg>`;

const languagesOf = (kind: string) => (kind === 'movie' ? [ENGLISH] : [CZECH, ENGLISH]);

const notAvailable = (message: string) => problem(404, message, { code: 'not_available' });

/** One of the person's own files. */
const FILE: Play = {
	id: 'file-1',
	stream: '/media/file-1',
	kind: 'file',
	host: 'library',
	hostLabel: 'Your files',
	language: { id: 'original', label: 'Original' },
	languages: [{ id: 'original', label: 'Original' }],
	subtitles: []
};

/** Two hosts for each language. Only the English streams come with subtitles. */
const playersOf = (provider: string, kind: string): SourcePlayer[] =>
	languagesOf(kind).flatMap((language) =>
		['alpha', 'beta'].map((host) => ({
			id: `${host}-${language.id}`,
			provider,
			providerLabel: provider === 'archive' ? 'Archive' : 'My files',
			host,
			hostLabel: host === 'alpha' ? 'Alpha' : 'Beta',
			language,
			subtitles:
				language === ENGLISH
					? [
							{ label: 'Czech', url: `/api/subtitles?fixture=cs&host=${host}`, default: true },
							{ label: 'English', url: `/api/subtitles?fixture=en&host=${host}`, default: false }
						]
					: []
		}))
	);

const sameItem = (a: LibraryItem, b: LibraryItem) =>
	a.kind === b.kind &&
	(a.slug && b.slug && a.provider === b.provider
		? a.slug === b.slug
		: Boolean(a.tmdbId) && a.tmdbId === b.tmdbId);
