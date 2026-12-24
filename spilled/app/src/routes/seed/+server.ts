import { titlePath } from '#lib/api/index.ts';
import type { ProfileState, Progress, Provider, Title } from '#lib/api/types.ts';
import { PROFILE_COOKIE } from '#lib/prefs.ts';
import { placesOf, stillIn } from '#lib/stills.svelte.ts';
import { vaultSeed } from '#lib/vault/seed.ts';
import { finder, type Watchable } from '#lib/watchable.ts';
import type { RequestHandler } from './$types';

/** The ones in sight get the picture of their episode, when it is there quickly enough. */
const IN_SIGHT = 5;
const STILLS_BUDGET = 120;

/**
 * The part of the vault Home shows first. Only the server can read which profile someone
 * uses before any script runs, so Home asks for this while it is rendered there.
 */
export const GET: RequestHandler = async ({ cookies, fetch }) => {
	const profile = cookies.get(PROFILE_COOKIE);
	const none = () => new Response(null, { status: 204 });
	if (!profile) return none();
	const get = async <T>(path: string) => {
		const response = await fetch(path);
		return response.ok ? ((await response.json()) as T) : undefined;
	};
	const [state, providers, list] = await Promise.all([
		get<ProfileState>(`/api/profiles/${encodeURIComponent(profile)}/state`),
		get<Provider[]>('/api/providers'),
		get<Watchable[] | null>('/watchable')
	]);
	const find = finder(providers, list);
	if (!state || !find) return none();
	const seed = vaultSeed(state, find);
	const signal = AbortSignal.timeout(STILLS_BUDGET);
	const withStill = async (p: Progress): Promise<Progress> => {
		const [place] = placesOf(p);
		if (!place) return p;
		const late = new Promise<undefined>((done) => signal.addEventListener('abort', () => done(undefined)));
		const title = await Promise.race([get<Title>(titlePath(place)).catch(() => undefined), late]);
		const still = stillIn(title, p);
		return still ? { ...p, still } : p;
	};
	const upNext = await Promise.all(seed.upNext.map((p, n) => (n < IN_SIGHT ? withStill(p) : p)));
	return Response.json({ ...seed, upNext }, { headers: { 'cache-control': 'private, no-store' } });
};
