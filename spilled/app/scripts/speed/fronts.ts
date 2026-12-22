import { execFileSync, spawn } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { createSecureServer, type Http2ServerRequest, type Http2ServerResponse } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { ART_PATH, image } from '../../fixtures/media.ts';
import type { LinkOptions } from './link.ts';

/** The pieces around the app that a real visitor has: HTTPS, HTTP/2, TMDB and a network. */

function certificate(): { key: string; cert: string } {
	const folder = mkdtempSync(join(tmpdir(), 'spilled-speed-'));
	try {
		const key = join(folder, 'key.pem');
		const cert = join(folder, 'cert.pem');
		const args = ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1'];
		args.push('-nodes', '-days', '2', '-subj', '/CN=app.test', '-keyout', key, '-out', cert);
		// Git's shell would turn "/CN" into a Windows path.
		execFileSync('openssl', args, { stdio: 'pipe', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
		return { key: readFileSync(key, 'utf8'), cert: readFileSync(cert, 'utf8') };
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

const fingerprint = (cert: string) =>
	createHash('sha256')
		.update(new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' }))
		.digest('base64');

type Handler = (req: Http2ServerRequest, res: Http2ServerResponse) => void;
async function secure(handler: Handler, tls: object) {
	const server = createSecureServer({ ...tls, allowHTTP1: true }, handler);
	server.on('sessionError', () => {});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	return { server, port: (server.address() as AddressInfo).port };
}

/** Headers of one connection only. HTTP/2 has no place for them. */
const HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'host']);

const forwardTo =
	(port: number): Handler =>
	(req, res) => {
		const headers: Record<string, string | string[]> = {
			host: req.authority || 'app.test',
			'x-forwarded-proto': 'https'
		};
		for (const [name, value] of Object.entries(req.headers)) {
			if (value !== undefined && !name.startsWith(':') && !HOP.has(name)) headers[name] = value;
		}
		const out = request({ port, host: '127.0.0.1', method: req.method, path: req.url, headers }, (answer) => {
			for (const [name, value] of Object.entries(answer.headers)) {
				if (value !== undefined && !HOP.has(name)) res.setHeader(name, value);
			}
			res.statusCode = answer.statusCode!;
			answer.pipe(res);
		});
		out.on('error', () => res.stream?.destroy());
		req.pipe(out);
	};

const pictures: Handler = async (req, res) => {
	const [, size, kind] = req.url.match(ART_PATH) ?? [];
	if (!size || !kind) return void res.writeHead(404).end();
	const answer = await image(kind, size);
	res.setHeader('timing-allow-origin', '*');
	for (const [name, value] of answer.headers) res.setHeader(name, value);
	res.end(Buffer.from(await answer.arrayBuffer()));
};

async function freePort(): Promise<number> {
	const probe = createServer();
	await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
	const { port } = probe.address() as AddressInfo;
	await new Promise((resolve) => probe.close(resolve));
	return port;
}

/** The real build in its own process, as it runs in production, with fixture data. */
export async function startApp() {
	const port = await freePort();
	const env = {
		...process.env,
		PORT: String(port),
		HOST: '127.0.0.1',
		SPILLED_FIXTURES: '1',
		SPILLED_FIXTURE_ART: 'tmdb',
		NODE_ENV: 'production'
	};
	const memory = new URL('./memory.ts', import.meta.url).href;
	const child = spawn(process.execPath, ['--import', memory, 'server/index.ts'], {
		env,
		stdio: ['ignore', 'ignore', 'inherit', 'ipc']
	});
	const origin = `http://127.0.0.1:${port}`;
	for (let tries = 0; ; tries++) {
		if (child.exitCode !== null) throw new Error('The app did not start. Run `npm run build` first.');
		if (await fetch(`${origin}/health/live`).then((r) => r.ok, () => false)) break;
		if (tries > 300) throw new Error('The app did not answer within 30 seconds.');
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	return {
		port,
		origin,
		/** Megabytes the process holds. */
		memory: () =>
			new Promise<number>((resolve) => {
				child.once('message', (bytes) => resolve(Number(bytes) / 1024 / 1024));
				child.send('memory');
			}),
		close: () => child.kill()
	};
}

/** HTTPS in front of the app and a stand-in for TMDB, both behind the same slow link. */
export async function startNetwork(app: number, link: Omit<LinkOptions, 'targets'>) {
	const tls = certificate();
	const front = await secure(forwardTo(app), tls);
	const tmdb = await secure((req, res) => void pictures(req, res), tls);
	const worker = new Worker(new URL('./link.ts', import.meta.url), {
		workerData: { ...link, targets: [front.port, tmdb.port] } satisfies LinkOptions
	});
	const [appPort, tmdbPort] = await new Promise<number[]>((resolve, reject) => {
		worker.once('message', resolve);
		worker.once('error', reject);
	});
	return {
		/** Makes Chrome use this network. Any other address leads nowhere. */
		chrome: [
			`--host-resolver-rules=MAP app.test:443 127.0.0.1:${appPort}, MAP image.tmdb.org:443 127.0.0.1:${tmdbPort}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`,
			// Trusts this certificate only. Ignoring errors instead would turn off Chrome's cache.
			`--ignore-certificate-errors-spki-list=${fingerprint(tls.cert)}`,
			'--disable-quic'
		],
		async close() {
			await worker.terminate();
			front.server.close();
			tmdb.server.close();
		}
	};
}
