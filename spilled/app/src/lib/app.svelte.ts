import { browser } from '$app/env';
import { goto } from '$app/navigation';
import { actions, reads, tabCache, type Account, type Profile, type Session } from './api/index.ts';
import * as disk from './api/persist.ts';
import { gate } from './auth/gate.ts';
import { getProfileId, setProfileId } from './prefs.ts';
import { Vault } from './vault/vault.svelte.ts';

/** Short messages for the person: something was added, undone or failed. */
class Notices {
	current = $state.raw<{ id: number; text: string }>();
	#id = 0;
	#timer: ReturnType<typeof setTimeout> | undefined;

	show(text: string): void {
		this.current = { id: ++this.#id, text };
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => (this.current = undefined), 4000);
	}
}

export const notices = new Notices();

/** Runs a change and says how it went. */
export async function attempt(
	action: () => Promise<unknown>,
	done: string,
	explain = (cause: unknown) => (cause as Error).message
): Promise<void> {
	try {
		await action();
		notices.show(done);
	} catch (cause) {
		notices.show(explain(cause));
	}
}

/** The tab's vault. On the server every request makes its own. */
const tabVault = browser
	? new Vault({
			disk: {
				read: (key) => disk.read('state', key),
				write: (key, value) => disk.write('state', key, value),
				remove: (key) => disk.remove('state', key)
			},
			guest: storage(),
			onrollback: (error) => notices.show(`That change was undone. ${error.message}`)
		})
	: undefined;

function storage(): Storage | undefined {
	try {
		return localStorage;
	} catch {
		return undefined;
	}
}

export const vault = (): Vault => tabVault ?? new Vault();

/**
 * Opens the right vault for whoever is signed in. When that just changed, the profile of
 * the last visit may be somebody else's, so nothing of it shows before the list agrees.
 */
export async function openVault(session: Session, { changed = false } = {}): Promise<void> {
	if (!tabVault) return;
	if (!session.account) {
		if (session.guest) tabVault.openGuest();
		return;
	}
	const saved = getProfileId();
	// The usual case: the profile chosen last time. Don't wait for the list.
	if (saved && !changed) {
		setProfileId(saved);
		void tabVault.open(saved);
	}
	const profiles = reads().profiles();
	await tabCache().refresh(profiles, { persist: true });
	const list = profiles.data;
	if (!list) return;
	const mine = list.find((p) => p.id === saved);
	if (mine) {
		if (changed) chooseProfile(mine);
		return;
	}
	if (saved) await forgetProfile();
	if (list.length === 1) chooseProfile(list[0]!);
	else if (list.length > 1) await goto('/profiles');
}

export function chooseProfile(profile: Profile): void {
	void tabVault?.flush();
	setProfileId(profile.id);
	void tabVault?.open(profile.id);
}

async function forgetProfile(): Promise<void> {
	setProfileId(null);
	await tabVault?.forget();
}

/** After signing in: nothing the last visitor saw may stay. */
export async function signedIn(_account: Account, next: string): Promise<void> {
	await tabCache().clear();
	const session = reads().session();
	await session.ready;
	if (session.data) await openVault(session.data, { changed: true });
	// `openVault` may have gone to the profile picker.
	if (location.pathname !== '/profiles') await goto(next, { replace: true, refreshAll: true });
}

export async function signOut(): Promise<void> {
	await tabVault?.flush();
	await actions.logout();
	await forgetProfile();
	await tabCache().clear();
	const session = reads().session();
	await session.ready;
	if (session.data) await openVault(session.data);
	await goto((session.data && gate(session.data, new URL('/', location.href))) ?? '/', {
		refreshAll: true
	});
}
