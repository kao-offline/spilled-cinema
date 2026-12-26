import { flushSync } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import type { ApiError } from '../../src/lib/api/request.ts';
import type { ProfileState, Progress, Title } from '../../src/lib/api/types.ts';
import { titleFromItem } from '../../src/lib/api/format.ts';
import { vaultSeed } from '../../src/lib/vault/seed.ts';
import { nextUp, topTitle, upNext, Vault, type VaultDisk } from '../../src/lib/vault/vault.svelte.ts';
import { ENTRIES, makeData } from '../../fixtures/data.ts';
import { fakeServer } from './server.ts';

const PROFILE = 'profile-owner';
const data = makeData('/api/fixture');
const title = (n: number): Title => data.title(ENTRIES[n]!);
const until = (check: () => boolean | Promise<boolean>) =>
	vi.waitFor(async () => expect(await check()).toBe(true));

function memoryDisk(): VaultDisk & { data: Map<string, string> } {
	const store = new Map<string, string>();
	return {
		data: store,
		read: async (key) => JSON.parse(store.get(key) ?? 'null') ?? undefined,
		write: async (key, value) => void store.set(key, JSON.stringify(value)),
		remove: async (key) => void store.delete(key)
	};
}

function memoryStorage(entries: Record<string, unknown> = {}) {
	const store = new Map(Object.entries(entries).map(([k, v]) => [k, JSON.stringify(v)]));
	return {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => void store.set(key, value)
	};
}

async function setup() {
	const server = await fakeServer({ login: 'owner' });
	const disk = memoryDisk();
	const rolledBack: ApiError[] = [];
	const options = {
		fetch: server.fetch,
		disk,
		onrollback: (e: ApiError) => rolledBack.push(e),
		retryDelays: [5, 5]
	};
	const vault = new Vault(options);
	const state = () => server.get<ProfileState>(`/api/profiles/${PROFILE}/state`);
	const progress = (code: string, t: number, at: number): [string, Progress] => [
		`files:series:x/${code}`,
		{ kind: 'series', provider: 'files', slug: 'x', code, t, d: 100, at }
	];
	return { server, disk, vault, options, rolledBack, state, progress };
}

describe('saved titles', () => {
	it('shows a change at once and saves only that title', async () => {
		const { vault, server, state } = await setup();
		await vault.open(PROFILE);
		vault.toggleFavorite(title(12));
		expect(vault.find(title(12))?.favorite).toBe(true);
		await until(() => vault.waiting === 0);
		expect((await state()).list[0]).toMatchObject({ slug: title(12).slug, favorite: true });
		const sent = (await server.seen()).filter((s) => s.path.endsWith('/list'));
		expect(sent).toHaveLength(1);
		expect(sent[0]).toMatchObject({ method: 'PATCH', body: { remove: [] } });
		expect((sent[0]!.body as { set: unknown[] }).set).toHaveLength(1);
	});

	it('takes a heart off again on the server too', async () => {
		const { vault, state } = await setup();
		await vault.open(PROFILE);
		const loved = vault.favorites[0]!;
		vault.toggleFavorite(loved);
		await until(() => vault.waiting === 0);
		expect((await state()).list.find((i) => i.slug === loved.slug)?.favorite).toBe(false);
	});

	it('undoes a change the server refuses', async () => {
		const { vault, server, rolledBack } = await setup();
		await vault.open(PROFILE);
		const before = vault.list;
		await server.rule({ path: '/list', status: 422 });
		vault.add(title(12));
		expect(vault.list).toHaveLength(before.length + 1);
		await until(() => rolledBack.length === 1);
		expect(vault.list).toEqual(before);
		expect(vault.waiting).toBe(0);
	});

	it('undoes a change after a server fault that does not pass', async () => {
		const { vault, server, rolledBack } = await setup();
		await vault.open(PROFILE);
		await server.rule({ path: '/list', status: 500 });
		vault.add(title(12));
		await until(() => rolledBack.length === 1);
		expect(vault.find(title(12))).toBeUndefined();
	});

	it('gets through a server fault that passes', async () => {
		const { vault, server, rolledBack, state } = await setup();
		await vault.open(PROFILE);
		await server.rule({ path: '/list', status: 503, times: 2 });
		vault.add(title(12));
		await until(() => vault.waiting === 0);
		expect(rolledBack).toHaveLength(0);
		expect((await state()).list[0]?.slug).toBe(title(12).slug);
	});

	it('keeps changes made offline, also over a restart', async () => {
		const { vault, server, options, state } = await setup();
		await vault.open(PROFILE);
		server.online(false);
		vault.add(title(12));
		await new Promise((resolve) => setTimeout(resolve, 60));
		expect(vault.find(title(12))).toBeDefined();
		server.online(true);
		const next = new Vault(options);
		await next.open(PROFILE);
		expect(next.find(title(12))).toBeDefined();
		await until(() => next.waiting === 0);
		expect((await state()).list[0]?.slug).toBe(title(12).slug);
	});

	it('leaves what another device saved in the meantime alone', async () => {
		const { vault, server, state } = await setup();
		await vault.open(PROFILE);
		const theirs = data.saved(ENTRIES[20]!, 5);
		await server.fetch(`/api/profiles/${PROFILE}/list`, {
			method: 'PATCH',
			body: JSON.stringify({ set: [theirs] })
		});
		vault.add(title(12));
		await until(() => vault.waiting === 0);
		const slugs = (await state()).list.map((i) => i.slug);
		expect(slugs).toContain(theirs.slug);
		expect(slugs).toContain(title(12).slug);
	});

	it('falls back to a merged full-list save when the server rejects PATCH', async () => {
		const { vault, server, state, rolledBack } = await setup();
		await vault.open(PROFILE);
		const theirs = data.saved(ENTRIES[20]!, 5);
		await server.fetch(`/api/profiles/${PROFILE}/list`, {
			method: 'PATCH',
			body: JSON.stringify({ set: [theirs] })
		});
		await server.rule({ path: '/list', method: 'PATCH', status: 405, times: 1 });

		vault.add(title(12));
		await until(() => vault.waiting === 0);
		vault.add(title(13));
		await until(() => vault.waiting === 0);

		const saved = await state();
		expect(saved.list.map((item) => item.slug)).toContain(theirs.slug);
		expect(saved.list.map((item) => item.slug)).toContain(title(12).slug);
		expect(saved.list.map((item) => item.slug)).toContain(title(13).slug);
		expect(rolledBack).toHaveLength(0);
		const writes = (await server.seen()).filter((entry) => entry.path.endsWith('/list'));
		expect(writes.map((entry) => entry.method)).toEqual(['PATCH', 'PATCH', 'PUT', 'PUT']);
		expect(writes[2]?.body).toEqual(saved.list.slice(1));
		expect(writes[3]?.body).toEqual(saved.list);
	});

	it('fills in new episodes but keeps chosen artwork', async () => {
		const { vault } = await setup();
		await vault.open(PROFILE);
		const known = vault.list[0]!;
		const fresh = title(0);
		fresh.meta!.poster = '/another.jpg';
		fresh.seasons.push({ number: 3, episodes: [{ code: 's03e01', number: 1 }] });
		vault.enrich(fresh);
		expect(vault.list[0]!.seasons).toHaveLength(3);
		expect(vault.list[0]!.poster).toBe(known.poster);
	});
});

describe('progress', () => {
	it('keeps the newest position of an episode', async () => {
		const { vault, progress, state } = await setup();
		await vault.open(PROFILE);
		vault.record(...progress('s01e01', 50, 2000));
		vault.record(...progress('s01e01', 10, 1000));
		expect(vault.progress['files:series:x/s01e01']?.t).toBe(50);
		await vault.flush();
		expect((await state()).progress['files:series:x/s01e01']?.t).toBe(50);
		expect(vault.waiting).toBe(0);
	});

	it('rolls back to the old position when refused', async () => {
		const { vault, server, progress, rolledBack } = await setup();
		await vault.open(PROFILE);
		vault.record(...progress('s01e01', 50, 2000));
		await vault.flush();
		await server.rule({ path: '/progress', status: 400 });
		vault.record(...progress('s01e01', 90, 3000));
		await vault.flush();
		expect(rolledBack).toHaveLength(1);
		expect(vault.progress['files:series:x/s01e01']?.t).toBe(50);
	});

	it('does not lose a position noted while the last one is being sent', async () => {
		const { vault, progress, state } = await setup();
		await vault.open(PROFILE);
		vault.record(...progress('s01e01', 50, 2000));
		const sending = vault.flush();
		vault.record(...progress('s01e01', 55, 7000));
		await sending;
		await vault.flush();
		expect((await state()).progress['files:series:x/s01e01']?.t).toBe(55);
	});
});

describe('guests', () => {
	it('stay in the browser and move into the profile at sign-in', async () => {
		const { server, state } = await setup();
		const guest = memoryStorage();
		const vault = new Vault({ fetch: server.fetch, guest });
		vault.openGuest();
		vault.toggleFavorite(title(12));
		vault.record('files:series:g/s01e01', {
			kind: 'series',
			code: 's01e01',
			t: 30,
			d: 100,
			at: Date.now()
		});
		expect((await server.seen()).some((s) => s.path.includes('/list'))).toBe(false);
		await vault.open(PROFILE);
		await until(() => vault.waiting === 0);
		const saved = await state();
		expect(saved.list[0]).toMatchObject({ slug: title(12).slug, favorite: true });
		expect(saved.progress['files:series:g/s01e01']?.t).toBe(30);
		expect(guest.getItem('spilled-library.guest.v2')).toBe('[]');
		expect(guest.getItem('spilled-progress.guest.v2')).toBe('{}');
	});

	it("read what the Rune app left, and survive storage that isn't theirs", () => {
		const item = data.saved(ENTRIES[3]!, 1);
		const vault = new Vault({ guest: memoryStorage({ 'spilled-library.guest.v2': [item] }) });
		vault.openGuest();
		expect(vault.list).toEqual([item]);
		const broken = new Vault({ guest: { getItem: () => '{nope', setItem: () => {} } });
		broken.openGuest();
		expect(broken.list).toEqual([]);
	});
});

it('forgets everything of a profile', async () => {
	const { vault, disk } = await setup();
	await vault.open(PROFILE);
	await until(() => disk.data.size > 0);
	await vault.forget();
	expect(vault.list).toEqual([]);
	expect(disk.data.size).toBe(0);
});

it('knows from the seed that nothing was started yet', () => {
	const vault = new Vault();
	expect(vault.known).toBe(false);
	vault.seed({ upNext: [], list: [] });
	expect(vault.known).toBe(true);
});

it('shows the seed until the real vault is there, then the same things', async () => {
	const { vault, state } = await setup();
	vault.seed(vaultSeed(await state()));
	const seeded = { next: vault.upNext, slugs: vault.list.map((i) => i.slug) };
	expect(seeded.next).toHaveLength(1);
	const top = topTitle(vault.list)!;
	const play = () => nextUp(titleFromItem(topTitle(vault.list)!)!, (code) => vault.progressFor(top, code));
	const before = play();
	expect(before).toMatchObject({ code: 's01e03', resume: true });
	await vault.open(PROFILE);
	flushSync();
	expect(vault.upNext).toEqual(seeded.next);
	expect(play()).toEqual(before);
	expect(vault.list.map((i) => i.slug)).toEqual(seeded.slugs);
});

describe('what to play next', () => {
	const show = title(0);
	const at = (code: string, t: number, when = 1): Record<string, Progress> => ({
		[code]: { kind: 'series', provider: show.provider, slug: show.slug, code, t, d: 100, at: when }
	});
	const next = (map: Record<string, Progress>) => nextUp(show, (code) => map[code]);

	it('starts, resumes and moves on', () => {
		expect(next({})).toEqual({ code: 's01e01', label: 'S1 E1', resume: false });
		expect(next(at('s01e03', 40))).toEqual({ code: 's01e03', label: 'S1 E3', resume: true });
		expect(next(at('s01e08', 95))).toMatchObject({ code: 's02e01', resume: false });
		expect(next(at('s02e08', 95))).toMatchObject({ code: 's01e01', resume: false });
	});

	it('offers one episode per title in "up next", newest first', () => {
		const list = [data.saved(ENTRIES[0]!, 1)];
		const map = { a: at('s01e01', 95, 1).s01e01!, b: at('s01e02', 95, 2).s01e02! };
		expect(upNext(map, list)).toMatchObject([{ code: 's01e03', label: 'S1 E3', t: 0 }]);
		expect(upNext(map, [])).toEqual([]);
	});
});
