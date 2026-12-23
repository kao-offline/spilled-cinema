import { writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { chromium, devices, type BrowserContext, type Page } from '@playwright/test';
import { startApp, startNetwork } from './fronts.ts';

/**
 * Measures the speed targets of the plan in Chrome, at phone and desktop size, and fails
 * when one is missed. Needs a build.
 *
 *   npm run speed              the targets, on 4G
 *   npm run speed -- --slow    slow 4G, for information: never fails
 *   npm run speed -- --runs 3
 */

const flag = (name: string) => process.argv.includes(`--${name}`);
const slow = flag('slow');
const runs = Number(process.argv[process.argv.indexOf('--runs') + 1]) || 5;
const NETWORK = slow ? { rtt: 170, down: 1.6, up: 0.75 } : { rtt: 60, down: 9, up: 3 };

const SIZES = {
	/** A mid-range phone is about four times slower than this kind of computer. */
	phone: { device: devices['Pixel 7'], cpu: 4 },
	desktop: { device: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }, cpu: 1 }
};
const APP = 'https://app.test';
const PROFILE_COOKIE = 'spilled_profile';
const SHOW = '/title/files/series/silent-harbour-0';

type Row = { size: string; what: string; value: number; limit?: number; unit: string; runs: number[] };
const rows: Row[] = [];
const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? NaN;
function report(size: string, what: string, unit: string, runs: number[], limit?: number, sum = median) {
	const value = sum(runs);
	rows.push({ size, what, value, limit, unit, runs });
	const shown = (n: number) => (unit === '' ? n.toFixed(3) : String(Math.round(n)));
	const verdict = limit === undefined ? '    ' : value < limit ? 'ok  ' : 'MISS';
	const target = limit === undefined ? '' : ` (under ${limit})`;
	console.log(`${verdict} ${size.padEnd(8)}${what.padEnd(38)}${shown(value)} ${unit}${target}  [${runs.map(shown).join(', ')}]`);
}

/** Runs in the page before anything else and keeps what the browser reports. */
function observe() {
	const seen = { lcp: 0, element: '', shift: 0, taps: [] as number[] };
	(window as unknown as { seen: typeof seen }).seen = seen;
	const watch = (type: string, each: (entry: never) => void, more = {}) =>
		new PerformanceObserver((list) => list.getEntries().forEach((e) => each(e as never))).observe({
			type,
			buffered: true,
			...more
		});
	watch('largest-contentful-paint', (e: { startTime: number; element?: Element }) => {
		seen.lcp = e.startTime;
		seen.element = e.element?.tagName ?? '';
	});
	watch('layout-shift', (e: { value: number; hadRecentInput: boolean }) => {
		if (!e.hadRecentInput) seen.shift += e.value;
	});
	watch(
		'event',
		(e: { interactionId: number; duration: number }) => {
			if (e.interactionId) seen.taps.push(e.duration);
		},
		{ durationThreshold: 16 }
	);
}
type Seen = { lcp: number; element: string; shift: number; taps: number[] };
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: Seen }).seen);

const ready = (page: Page) =>
	page.waitForFunction(() => performance.getEntriesByName('spilled:ready').length > 0);

async function openPage(context: BrowserContext, cpu: number): Promise<Page> {
	const page = await context.newPage();
	const devtools = await context.newCDPSession(page);
	await devtools.send('Emulation.setCPUThrottlingRate', { rate: cpu });
	return page;
}

/** Loads Home and waits until the largest paint can't change any more. */
async function home(page: Page): Promise<Seen> {
	await page.goto(APP, { waitUntil: 'load' });
	await ready(page);
	await page.waitForFunction(() => (window as unknown as { seen: Seen }).seen.lcp > 0);
	await page.waitForTimeout(700);
	return seen(page);
}

/** Compressed size of every script Home loaded. */
const scripts = (page: Page) =>
	page.evaluate(() => {
		const files = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
		const js = files.filter((f) => /\.js(\?|$)/.test(f.name));
		return js.reduce((sum, f) => sum + f.encodedBodySize, 0) / 1024;
	});

/**
 * Taps the first link to a title and times it from inside the page: until anything
 * changed on screen, and until the title is there.
 */
async function openTitle(page: Page, touch: boolean, prefetch: boolean) {
	const link = page.locator('main section a[href^="/title/"]').nth(2);
	await link.scrollIntoViewIfNeeded();
	const href = (await link.getAttribute('href'))!;
	const name = (await link.locator('.caption span').first().textContent())!.trim();
	if (prefetch) {
		const loaded = page.waitForResponse((r) => r.url().includes(`/api/titles/${href.slice(7)}`));
		if (touch) await link.dispatchEvent('touchstart');
		else await link.hover();
		await (await loaded).finished();
		await page.waitForTimeout(100);
	}
	const timing = page.evaluate(
		(name) =>
			new Promise<{ first: number; content: number }>((resolve) => {
				let start = 0;
				let first = 0;
				addEventListener('click', (e) => (start = e.timeStamp), { capture: true, once: true });
				new MutationObserver((_, observer) => {
					// The frame after the change is the one people see.
					requestAnimationFrame(() =>
						setTimeout(() => {
							const now = performance.now();
							first ||= now - start;
							if (document.querySelector('main h1')?.textContent?.trim() !== name) return;
							observer.disconnect();
							resolve({ first, content: now - start });
						})
					);
				}).observe(document.body, { childList: true, subtree: true, characterData: true });
			}),
		name
	);
	await page.waitForTimeout(50);
	if (touch) await link.tap();
	else await link.click();
	return timing;
}

/** Taps play on an episode and times it until the first picture. */
async function playEpisode(page: Page, episode: number): Promise<number> {
	await page.goto(APP + SHOW, { waitUntil: 'load' });
	await ready(page);
	const link = page.locator(`main ul a[href$="e0${episode}"]`);
	await link.scrollIntoViewIfNeeded();
	await page.evaluate(() => {
		const w = window as unknown as { pressed: number };
		addEventListener('click', (e) => (w.pressed = e.timeStamp), { capture: true, once: true });
	});
	await link.click();
	await page.waitForFunction(() => performance.getEntriesByName('spilled:first-frame').length > 0, null, {
		timeout: 30_000
	});
	return page.evaluate(
		() =>
			performance.getEntriesByName('spilled:first-frame')[0]!.startTime -
			(window as unknown as { pressed: number }).pressed
	);
}

/** The slowest of a handful of everyday taps. */
async function tapAround(page: Page): Promise<number> {
	await page.goto(APP + SHOW, { waitUntil: 'load' });
	await ready(page);
	await page.waitForTimeout(500);
	for (const name of ['Favorite', 'Season 2', 'Season 1', 'Favorite', 'More', 'Close']) {
		await page.getByRole('button', { name }).first().click();
		await page.waitForTimeout(300);
	}
	const { taps } = await seen(page);
	await page.goto(APP, { waitUntil: 'load' });
	await ready(page);
	await page.waitForTimeout(500);
	await page.getByRole('link', { name: 'Search' }).first().click();
	await page.waitForURL(/search/);
	await page.locator('input[type=search], input[name=q]').first().pressSequentially('harbour', { delay: 60 });
	await page.waitForTimeout(800);
	await page.getByRole('link', { name: 'Explore' }).first().click();
	await page.waitForURL(/explore/);
	await page.waitForTimeout(500);
	return Math.max(0, ...taps, ...(await seen(page)).taps);
}

async function measure(size: keyof typeof SIZES, app: { origin: string }, chrome: string[]) {
	const { device, cpu } = SIZES[size];
	const touch = size === 'phone';
	const { defaultBrowserType: _, ...options } = device;
	// Some Windows programs make Chrome keep a tree for screen readers, which slows every frame.
	const args = [...chrome, '--disable-renderer-accessibility'];
	const browser = await chromium.launch({ channel: 'chrome', args });
	const all: Record<'first' | 'repeat' | 'js' | 'shift' | 'nav' | 'content' | 'cold' | 'play' | 'taps', number[]> = {
		first: [], repeat: [], js: [], shift: [], nav: [], content: [], cold: [], play: [], taps: []
	};
	try {
		for (let run = 0; run < runs; run++) {
			await fetch(`${app.origin}/api/fixture/reset`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' }
			});
			// A context is a new browser: nothing cached, no open connections.
			const context = await browser.newContext(options);
			await context.addInitScript(observe);
			await signIn(context, app.origin);
			let page = await openPage(context, cpu);
			const first = await home(page);
			all.first.push(first.lcp);
			all.shift.push(first.shift);
			all.js.push(await scripts(page));
			await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
			await page.waitForTimeout(500);
			await page.close();

			page = await openPage(context, cpu);
			const repeat = await home(page);
			all.repeat.push(repeat.lcp);
			all.shift.push(repeat.shift);

			const warm = await openTitle(page, touch, true);
			all.nav.push(warm.first);
			all.content.push(warm.content);
			await page.waitForTimeout(500);
			all.shift.push((await seen(page)).shift);

			await home(page);
			all.cold.push((await openTitle(page, touch, false)).content);

			all.play.push(await playEpisode(page, 1 + (run % 8)));
			all.taps.push(await tapAround(page));
			all.shift.push((await seen(page)).shift);
			await context.close();
			// Whatever was still on its way must not slow the next visitor down.
			await new Promise((resolve) => setTimeout(resolve, 2000));
		}
	} finally {
		await browser.close();
	}
	const gate = (limit: number) => (slow ? undefined : limit);
	report(size, 'Home, first visit: largest paint', 'ms', all.first, gate(1200));
	report(size, 'Home, repeat visit: largest paint', 'ms', all.repeat, gate(400));
	report(size, 'Open a prefetched title: response', 'ms', all.nav, gate(50));
	report(size, 'Open a prefetched title: content', 'ms', all.content, gate(200));
	report(size, 'Open a title without prefetch', 'ms', all.cold);
	report(size, 'Slowest tap', 'ms', all.taps, gate(100));
	report(size, 'Layout shift, worst page', '', all.shift, gate(0.001), (v) => Math.max(...v));
	report(size, 'Scripts on Home, compressed', 'KB', all.js, gate(70));
	report(size, 'Play to first frame (small test video)', 'ms', all.play, gate(1000));
}

/** The cookies of a signed-in owner with a profile: a returning person has the fullest Home. */
async function signIn(context: BrowserContext, origin: string) {
	const answer = await fetch(`${origin}/api/login`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ login: 'owner', password: 'fixture-pass' })
	});
	const [name, value] = answer.headers.get('set-cookie')!.split(';')[0]!.split('=');
	await context.addCookies([
		{ name: name!, value: value!, url: APP },
		{ name: PROFILE_COOKIE, value: 'profile-owner', url: APP }
	]);
}

/** Without the network: what the server itself adds. */
async function measureServer(app: { origin: string }) {
	const time = async (path: string) => {
		const took: number[] = [];
		for (let i = 0; i < 60; i++) {
			const start = performance.now();
			await (await fetch(app.origin + path)).arrayBuffer();
			took.push(performance.now() - start);
		}
		return took.slice(10);
	};
	const show = async (what: string, path: string, limit?: number) => {
		const took = await time(path);
		report('server', what, 'ms', [median(took)], limit);
	};
	await show('API answer from memory', '/api/feeds', slow ? undefined : 15);
	await show('Home, rendered', '/');
}

const app = await startApp();
const network = await startNetwork(app.port, NETWORK);
try {
	console.log(`${slow ? 'Slow 4G' : '4G'}: ${NETWORK.rtt} ms round trip, ${NETWORK.down} Mbit/s. ${runs} runs each, median.`);
	for (const size of Object.keys(SIZES) as (keyof typeof SIZES)[]) {
		await measure(size, app, network.chrome);
	}
	await measureServer(app);
	await new Promise((resolve) => setTimeout(resolve, 3000));
	report('server', 'Memory after all this', 'MB', [await app.memory()], slow ? undefined : 150);
} finally {
	app.close();
	await network.close();
}
const missed = rows.filter((r) => r.limit !== undefined && !(r.value < r.limit));
writeFileSync(
	'speed-report.json',
	JSON.stringify({ at: new Date().toISOString(), cpu: cpus()[0]?.model, network: NETWORK, rows }, null, '\t')
);
console.log(missed.length ? `\n${missed.length} target(s) missed.` : '\nEvery target met.');
process.exit(missed.length ? 1 : 0);
