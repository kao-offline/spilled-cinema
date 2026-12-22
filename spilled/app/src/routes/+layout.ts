import { browser } from '$app/env';
import { redirect } from '@sveltejs/kit';
import { reads } from '#lib/api/index.ts';
import { cameWithPage, settle } from '#lib/api/load.ts';
import { request } from '#lib/api/request.ts';
import { vault } from '#lib/app.svelte.ts';
import { gate } from '#lib/auth/gate.ts';
import { legacyHash } from '#lib/legacy.ts';
import type { VaultSeed } from '#lib/vault/vault.svelte.ts';
import type { LayoutLoad } from './$types';

/** Who is asking decides what the page is, so this waits longer than content does. */
const SESSION_BUDGET = 2000;
/** Home is worth waiting a moment for. Past this it goes out without the vault. */
const SEED_BUDGET = 250;
const SEED = '/seed';

export const load: LayoutLoad = async ({ fetch, url, route, untrack }) => {
	if (browser) {
		const moved = legacyHash(location.hash);
		if (moved) redirect(307, moved);
	}
	const session = reads(fetch).session();
	const tab = vault();
	const home = untrack(() => route.id) === '/';
	const seeded = home && (!browser || cameWithPage(SEED)) ? seedVault() : undefined;
	await settle([session], { budget: SESSION_BUDGET });
	const elsewhere = gate(session.data, url);
	if (elsewhere) redirect(307, elsewhere);
	const allowed = session.data?.account || session.data?.guest;
	const providers = allowed ? reads(fetch).providers() : undefined;
	if (providers) await settle([providers]);
	await seeded;
	return { session, providers, vault: tab };

	async function seedVault() {
		const signal = browser ? undefined : AbortSignal.timeout(SEED_BUDGET);
		const seed = await request<VaultSeed | undefined>(fetch, SEED, { signal }).catch(() => undefined);
		tab.seed(seed);
	}
};
