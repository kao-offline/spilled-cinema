import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import { getRequest, setResponse } from '@sveltejs/kit/node';
import { getBackend, isBackendPath, setBackend } from './backend.ts';
import { compress } from './compress.ts';

/**
 * The one process that serves pages and the API. Set `SPILLED_FIXTURES=1` for made-up
 * data, or `SPILLED_API_ORIGIN` to use a server that already runs.
 */

/** The visitor's address, for the page renderer. Never taken from outside. */
const ADDRESS = 'x-spilled-client';
process.env.ADDRESS_HEADER = ADDRESS;
process.env.PROTOCOL_HEADER ??= 'x-forwarded-proto';

export async function start({ port, host }: { port: number; host: string }) {
	const { SPILLED_API_ORIGIN, SPILLED_FIXTURES } = process.env;
	if (SPILLED_API_ORIGIN) setBackend((await import('./proxy.ts')).proxyTo(SPILLED_API_ORIGIN));
	else if (SPILLED_FIXTURES) {
		setBackend((await import('../fixtures/backend.ts')).fixtureBackend());
	}
	if (!getBackend()) {
		throw new Error(
			'No API to serve. spilled/core and spilled/media are not wired in yet: set SPILLED_API_ORIGIN to a running server, or SPILLED_FIXTURES=1.'
		);
	}
	// A path in a variable: the build makes this file, so there are no types for it.
	const built = new URL('../build/handler.js', import.meta.url).href;
	const { handler } = (await import(built)) as {
		handler(req: IncomingMessage, res: ServerResponse, next: () => void): void;
	};

	const server = createServer((req, res) => {
		// TODO(core): use its `clientIpReader` once merged, so visitors behind the tunnel
		// don't all share one address.
		const clientIp = req.socket.remoteAddress ?? '';
		req.headers[ADDRESS] = clientIp;
		req.headers['x-forwarded-proto'] ??= 'http';
		const path = (req.url ?? '/').split('?')[0]!;
		if (isBackendPath(path)) void api(req, res, clientIp);
		else handler(req, res, () => res.writeHead(404).end());
	});
	// Longer than any proxy in front keeps a connection, so none is cut mid-request.
	server.keepAliveTimeout = 75_000;
	server.headersTimeout = 80_000;
	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(port, host, resolve);
	});
	return {
		server,
		async close() {
			server.close();
			server.closeAllConnections();
			await getBackend()?.close?.();
		}
	};
}

async function api(req: IncomingMessage, res: ServerResponse, clientIp: string) {
	try {
		const proto = String(req.headers['x-forwarded-proto']).split(',')[0];
		const request = getRequest({
			request: req,
			response: res,
			base: `${proto}://${req.headers.host ?? 'localhost'}`,
			bodySizeLimit: 8 * 1024 * 1024
		});
		const answer = await getBackend()!.handle(request, clientIp);
		const response = answer ?? Response.json({ error: 'Not found.' }, { status: 404 });
		setResponse(res, await compress(request, response));
	} catch (cause) {
		if (res.destroyed) return;
		if (res.headersSent) return res.destroy();
		const bad = (cause as { status?: number }).status === 400;
		if (!bad) console.error(cause);
		res.writeHead(bad ? 400 : 500, { 'content-type': 'application/json' });
		res.end(JSON.stringify({ error: bad ? 'That request is not valid.' : 'Something went wrong on the server.' }));
	}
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
