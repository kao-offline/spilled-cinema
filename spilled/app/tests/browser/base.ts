import { expect, test as base, type Page } from '@playwright/test';

export { expect, type Page };
export const PRIVATE = 'http://localhost:4312';
export const FRESH = 'http://localhost:4313';
export const PASSWORD = 'fixture-pass';
/** Has an episode that was left at 0:40 in the fixtures. */
export const SHOW = '/title/files/series/silent-harbour-0';
export const WATCH = '/watch/files/series/silent-harbour-0';
/** On neither anybody's list nor half watched. */
export const NEW_SHOW = 'winter-orchard-10';

type Rule = { path: string; method?: string; status?: number; delay?: number; times?: number };
type Seen = { method: string; path: string; body?: unknown };

/** Controls the fixture server behind the page. */
export class World {
	readonly page: Page;
	readonly origin: string;
	constructor(page: Page, origin: string) {
		this.page = page;
		this.origin = origin;
	}
	at = (origin: string) => new World(this.page, origin);
	/** Always as JSON: the page server refuses anything a form on another site could send. */
	#post = async (path: string, data: object) => {
		const answer = await this.page.request.post(this.origin + path, { data });
		if (!answer.ok()) throw new Error(`${path} answered ${answer.status()}`);
	};
	reset = () => this.#post('/api/fixture/reset', {});
	rule = (rule: Rule) => this.#post('/api/fixture/rule', rule);
	noSources = () => this.#post('/api/fixture/no-sources', {});
	/** Only files can be played, and every title says whether it can. TMDB knows many more. */
	ownFiles = () => this.#post('/api/fixture/own-files', {});
	signOut = () => this.#post('/api/logout', {});
	seen = async (path: string) =>
		((await (await this.page.request.get(`${this.origin}/api/fixture/seen`)).json()) as Seen[]).filter(
			(s) => s.path.includes(path)
		);
	signIn = (login = 'owner') => this.#post('/api/login', { login, password: PASSWORD });
}

/** Leaving a page cuts off what it was still fetching ahead. */
const CUT_OFF = /dynamically imported module|preload CSS|module script/;

/** `world` is reset for every test. Anything a page logs as an error fails the test. */
export const test = base.extend<{ world: World; problems: string[] }>({
	world: async ({ page, baseURL }, use) => {
		const world = new World(page, baseURL!);
		await world.reset();
		await use(world);
	},
	problems: [
		async ({ page }, use) => {
			const problems: string[] = [];
			page.on('pageerror', (error) => {
				if (!CUT_OFF.test(String(error))) problems.push(String(error));
			});
			page.on('console', (message) => {
				const text = message.text();
				// The browser reports every refused request. Tests ask for some on purpose.
				if (message.type() === 'error' && !/Failed to load resource/.test(text) && !CUT_OFF.test(text)) problems.push(text);
				if (/hydration/i.test(text)) problems.push(text);
			});
			await use(problems);
			expect(problems).toEqual([]);
		},
		{ auto: true }
	]
});

/** Waits until the page answers to clicks. */
export const open = async (page: Page, path: string) => {
	await page.goto(path);
	await page.waitForFunction(() => performance.getEntriesByName('spilled:ready').length > 0);
};

/** Whether a mark set on the window survived, so no full page load happened. */
export const markTab = (page: Page) => page.evaluate(() => void ((window as never as { tab: 1 }).tab = 1));
export const sameTab = (page: Page) =>
	page.evaluate(() => (window as never as { tab?: 1 }).tab === 1);
