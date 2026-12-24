import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self } from '$app/service-worker';

/**
 * Makes the app start without a connection. It never decides which version runs: pages
 * always come from the server when it answers, and name the scripts that belong to them.
 */

const PREFIX = 'spilled-app-';
const CACHE = PREFIX + version;
/** Starts the app at any address. See `routes/shell`. */
const SHELL = '/shell';
/** A server that takes longer is treated as gone, if there is something to show instead. */
const PATIENCE = 8000;

const scripts = immutable.map((file) => `/${file.path}`);
// Each file once: the cache refuses a list with doubles.
const files = [SHELL, ...assets.map((file) => `/${file.path}`)];
const known = new Set(scripts);

type Router = { addRoutes?(rules: unknown): Promise<void> };

self.addEventListener('install', (event) => {
	// Video never needs us. Where the browser can, it doesn't even wake us up for it.
	const direct = ['/api/*', '/media/*'].map((pathname) => ({
		condition: { urlPattern: { pathname } },
		source: 'network'
	}));
	void (event as unknown as Router).addRoutes?.(direct)?.catch(() => {});
	event.waitUntil(install());
});

async function install() {
	const cache = await caches.open(CACHE);
	// The same file can be in the last version's cache: names carry a hash of the content.
	const missing: string[] = [];
	for (const path of scripts) {
		const old = await caches.match(path);
		if (old) await cache.put(path, old);
		else missing.push(path);
	}
	await cache.addAll([...missing, ...files.map((path) => new Request(path, { cache: 'reload' }))]);
	await self.skipWaiting();
}

self.addEventListener('activate', (event) => {
	event.waitUntil(activate());
});

async function activate() {
	await self.registration.navigationPreload?.enable();
	// Keep the version before this one: an open tab may still ask for one of its files.
	const old = (await caches.keys()).filter((key) => key.startsWith(PREFIX) && key !== CACHE);
	await Promise.all(old.slice(0, -1).map((key) => caches.delete(key)));
	await self.clients.claim();
}

self.addEventListener('fetch', (event) => {
	const { request } = event;
	const url = new URL(request.url);
	if (request.method !== 'GET' || url.origin !== self.location.origin) return;
	if (request.mode === 'navigate') {
		event.respondWith(page(event));
	} else if (url.pathname.startsWith('/_app/immutable/')) {
		event.respondWith(script(request, url.pathname));
	} else if (files.includes(url.pathname) && url.pathname !== SHELL) {
		event.respondWith(fetch(request).catch(() => fromCache(url.pathname)));
	}
});

/** From the server, or the empty shell when it can't be reached. Never an old page. */
async function page(event: FetchEvent): Promise<Response> {
	const answer = (async () => {
		const preloaded = (await event.preloadResponse) as Response | undefined;
		return preloaded ?? (await fetch(event.request));
	})();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<undefined>((resolve) => {
		timer = setTimeout(() => resolve(undefined), PATIENCE);
	});
	try {
		return (await Promise.race([answer, late])) ?? (await caches.match(SHELL)) ?? (await answer);
	} catch {
		return fromCache(SHELL);
	} finally {
		clearTimeout(timer);
	}
}

/** Named after their content, so a copy is always right. */
async function script(request: Request, path: string): Promise<Response> {
	return (known.has(path) && (await caches.match(path))) || fetch(request).catch(() => fromCache(path));
}

async function fromCache(path: string): Promise<Response> {
	return (await caches.match(path)) ?? Response.error();
}
