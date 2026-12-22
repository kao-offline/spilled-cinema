import type { ProfileState } from '#lib/api/types.ts';
import { PROFILE_COOKIE } from '#lib/prefs.ts';
import { vaultSeed } from '#lib/vault/seed.ts';
import type { RequestHandler } from './$types';

/**
 * The part of the vault Home shows first. Only the server can read which profile someone
 * uses before any script runs, so Home asks for this while it is rendered there.
 */
export const GET: RequestHandler = async ({ cookies, fetch }) => {
	const profile = cookies.get(PROFILE_COOKIE);
	const none = () => new Response(null, { status: 204 });
	if (!profile) return none();
	const response = await fetch(`/api/profiles/${encodeURIComponent(profile)}/state`);
	if (!response.ok) return none();
	const state = (await response.json()) as ProfileState;
	return Response.json(vaultSeed(state), { headers: { 'cache-control': 'private, no-store' } });
};
