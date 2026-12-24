import { createServer, type IncomingMessage, type RequestListener, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { pathToFileURL } from 'node:url';
import { getBackend, isBackendPath, setBackend, wallOf, type Backend } from './backend.ts';
import { withAccounts } from './account-backend.ts';
import { compress } from './compress.ts';
import { connectMedia, loadMedia, type Core, type Service } from './media.ts';

/**
 * The one process that serves pages and the API. Set `SPILLED_FIXTURES=1` for made-up
 * data, `SPILLED_API_ORIGIN` for a compatible API, or `SPILLED_LEGACY_API_ORIGIN` for the
 * existing Spilled Node server. With the last one, `TMDB_API_KEY` brings banners, logos and
 * episode pictures, and `SPILLED_FILM_DATA_PATH` is the folder that keeps them and chosen artwork.
 *
 * In production only this folder, `build`, `spilled/core` and `spilled/media` are there, so nothing here
 * may import a package.
 */

/** The visitor's address, for the page renderer. Never taken from outside. */
const ADDRESS = 'x-spilled-client';
process.env.ADDRESS_HEADER = ADDRESS;
process.env.PROTOCOL_HEADER ??= 'x-forwarded-proto';

/** What we use of `spilled/core`. TODO: import it with its own types once it is merged. */
type CoreModule = {
	loadEnvFiles(): void;
	optionsFromEnv(): object;
	createCore(options: object): Promise<Core & { listening(address: AddressInfo): void }>;
	createPipeline(parts: { core: Service; services: Service[] }): Backend['handle'];
	clientIpReader(trusted: string[]): (peer: string, headers: Headers) => string;
	trustedProxies(): string[];
	toNodeListener(handle: (request: Request, clientIp: string) => Promise<Response>): RequestListener;
};

type Handler = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;

/** The API in this process: accounts and network from core, films from media. */
async function startCore() {
	// A path in a variable: these files are built, so TypeScript can't find them.
	const path = new URL('../../core/dist/index.js', import.meta.url).href;
	const module = (await import(path).catch((cause: unknown) => {
		throw new Error(
			'No API to serve. Build spilled/core, set SPILLED_API_ORIGIN or SPILLED_LEGACY_API_ORIGIN to a running server, or set SPILLED_FIXTURES=1.',
			{ cause }
		);
	})) as CoreModule;
	module.loadEnvFiles();
	const core = await module.createCore(module.optionsFromEnv());
	const mediaModule = await loadMedia();
	if (!mediaModule) console.warn('spilled/media is not built: there is nothing to watch.');
	const services = mediaModule ? [connectMedia(mediaModule, core)] : [];
	const handle = module.createPipeline({ core, services });
	setBackend({
		handle,
		// Past the guard, which keeps visitors out of a private server. This is only what is
		// popular on TMDB, and with no viewer media says nothing about what is here.
		wall: async () =>
			wallOf(
				await services[0]?.handle(new Request('http://localhost/api/discover'), { viewer: null, clientIp: '' })
			),
		async close() {
			for (const service of [...services, core]) await service.close();
		}
	});
	return {
		listening: core.listening.bind(core),
		clientIp: module.clientIpReader(module.trustedProxies()),
		api: module.toNodeListener(async (request, clientIp) =>
			compress(
				request,
				(await handle(request, clientIp)) ?? Response.json({ error: 'Not found.' }, { status: 404 })
			)
		)
	};
}

export async function start({ port, host }: { port: number; host: string }) {
	const { SPILLED_API_ORIGIN, SPILLED_FIXTURES, SPILLED_LEGACY_API_ORIGIN, SPILLED_ACCOUNT_API_ORIGIN } = process.env;
	if (SPILLED_LEGACY_API_ORIGIN) {
		const accounts = SPILLED_ACCOUNT_API_ORIGIN
			? (await import('./proxy.ts')).proxyTo(SPILLED_ACCOUNT_API_ORIGIN)
			: undefined;
		const { withFilmData } = await import('./film-data.ts');
		const { Tmdb } = await import('./tmdb.ts');
		const { TMDB_API_KEY, SPILLED_FILM_DATA_PATH: folder } = process.env;
		if (!TMDB_API_KEY) console.warn('TMDB_API_KEY is not set: no banners, logos or episode pictures.');
		const films = withFilmData((await import('./legacy-backend.ts')).legacyBackend(SPILLED_LEGACY_API_ORIGIN), {
			tmdb: TMDB_API_KEY ? new Tmdb(TMDB_API_KEY, { file: folder && `${folder}/tmdb.json` }) : undefined,
			artworkFile: folder && `${folder}/artwork.json`,
			async mayChoose(request, clientIp) {
				if (!accounts) return true;
				const headers = { cookie: request.headers.get('cookie') ?? '' };
				const answer = await accounts.handle(new Request(new URL('/api/session', request.url), { headers }), clientIp);
				return Boolean(answer?.ok && ((await answer.json()) as { account?: unknown }).account);
			}
		});
		setBackend(accounts ? withAccounts(films, accounts) : films);
		// So the first visitor doesn't wait for every picture of Home.
		const warm = () => void films.handle(new Request('http://localhost/api/feeds'), '').catch(() => {});
		warm();
		setInterval(warm, 30 * 60_000).unref();
	} else if (SPILLED_API_ORIGIN) setBackend((await import('./proxy.ts')).proxyTo(SPILLED_API_ORIGIN));
	else if (SPILLED_FIXTURES) {
		setBackend((await import('../fixtures/backend.ts')).fixtureBackend());
	}
	const core = getBackend() ? undefined : await startCore();
	const { handler: pages } = (await import(
		new URL('../build/handler.js', import.meta.url).href
	)) as { handler: Handler };

	const server = createServer((req, res) => {
		const peer = req.socket.remoteAddress ?? '';
		req.headers[ADDRESS] = core ? core.clientIp(peer, forwarded(req)) : peer;
		req.headers['x-forwarded-proto'] ??= 'http';
		// Without core, the page renderer hands these to the backend itself.
		if (core && isBackendPath((req.url ?? '/').split('?')[0]!)) core.api(req, res);
		else pages(req, res, () => res.writeHead(404).end());
	});
	// Longer than any proxy in front keeps a connection, so none is cut mid-request.
	server.keepAliveTimeout = 75_000;
	server.headersTimeout = 80_000;
	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(port, host, resolve);
	});
	core?.listening(server.address() as AddressInfo);
	return {
		server,
		async close() {
			server.close();
			server.closeAllConnections();
			await getBackend()?.close?.();
		}
	};
}

/** The headers a proxy in front may name the visitor in. */
function forwarded(req: IncomingMessage): Headers {
	const headers = new Headers();
	for (const name of ['cf-connecting-ip', 'x-forwarded-for']) {
		const value = req.headers[name];
		if (value) headers.set(name, String(value));
	}
	return headers;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	const port = Number(process.env.PORT ?? 3000);
	const host = process.env.HOST ?? '0.0.0.0';
	const running = await start({ port, host });
	console.log(`Spilled Cinema is on http://localhost:${port}`);
	const stop = () => void running.close().then(() => process.exit(0));
	process.on('SIGTERM', stop);
	process.on('SIGINT', stop);
}
