import { browser } from '$app/env';
import { goto } from '$app/navigation';
import {
	actions,
	reads,
	tabCache,
	type Account,
	type LibraryItem,
	type Profile,
	type Session,
	type Title
} from './api/index.ts';
import * as disk from './api/persist.ts';
import { gate } from './auth/gate.ts';
import type { IconName } from './ui/icons.ts';
import { getProfileId, setProfileId } from './prefs.ts';
import { stills } from './stills.svelte.ts';
import { Vault } from './vault/vault.svelte.ts';

export type Notice = {
	text: string;
	icon?: IconName;
	/** A poster of what it is about. */
	image?: string | null | undefined;
	/** One thing to do about it, such as taking it back. */
	action?: { label: string; onclick: () => void };
};
const NOTICE_STAYS = 5000;

/** Short messages for the person: something was added, undone or failed. */
class Notices {
	current = $state.raw<Notice & { id: number }>();
	#id = 0;
	#timer: ReturnType<typeof setTimeout> | undefined;

	show(text: string, more: Omit<Notice, 'text'> = {}): void {
		this.current = { id: ++this.#id, text, ...more };
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => this.hide(), NOTICE_STAYS);
	}
	hide(): void {
		clearTimeout(this.#timer);
		this.current = undefined;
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
		notices.show(done, { icon: 'check' });
	} catch (cause) {
		notices.show(explain(cause), { icon: 'info' });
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
			waits: true,
			onrollback: (error) => notices.show(`That change was undone. ${error.message}`, { icon: 'info' })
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

/** Puts a title in the vault or takes it out, and says so. */
export function keep(title: Title, saved: LibraryItem | undefined): void {
	const { name, image } = { name: title.title, image: title.meta?.poster ?? title.poster };
	if (saved) {
		vault().remove(saved);
		notices.show(`${name} is out of your vault`, {
			icon: 'trash-2',
			image,
			action: { label: 'Undo', onclick: () => vault().addItem(saved) }
		});
	} else {
		vault().add(title);
		notices.show(`${name} is in your vault`, { icon: 'check', image });
	}
}

/** The same for favorites. A favorite is always in the vault too. */
export function favor(title: Title | LibraryItem): void {
	vault().toggleFavorite(title);
	const { tmdbId } = 'at' in title ? title : { tmdbId: title.meta?.tmdbId };
	const on = vault().find({ ...title, tmdbId })?.favorite;
	notices.show(on ? `${title.title} is in your favorites` : `${title.title} is no longer a favorite`, {
		icon: 'heart',
		image: ('meta' in title ? title.meta?.poster : undefined) ?? title.poster
	});
}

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
	stills.forget();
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
