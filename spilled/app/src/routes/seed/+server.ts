import type { ProfileState, Provider } from '#lib/api/types.ts';
import { PROFILE_COOKIE } from '#lib/prefs.ts';
import { vaultSeed } from '#lib/vault/seed.ts';
import { finder, type Watchable } from '#lib/watchable.ts';
import type { RequestHandler } from './$types';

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
	return Response.json(vaultSeed(state, find), { headers: { 'cache-control': 'private, no-store' } });
};
