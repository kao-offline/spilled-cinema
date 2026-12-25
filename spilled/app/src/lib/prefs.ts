import { browser } from '$app/env';

/** Small choices kept in this browser, under the names the Rune app used. */
export type PrefKey =
	| 'spilled-lang'
	| 'spilled-subs'
	| 'spilled-subs-lang'
	| 'spilled-fit'
	| 'spilled-cues'
	| 'spilled-remote'
	| 'spilled-autoplay'
	| 'spilled-look'
	| 'spilled-motion'
	| 'spilled-walls'
	| 'spilled-searches';

export function getPref(key: PrefKey): string | null {
	try {
		return browser ? localStorage.getItem(key) : null;
	} catch {
		return null;
	}
}

export function setPref(key: PrefKey, value: string | null): void {
	try {
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {
		// Blocked storage: the choice lasts until the tab closes.
	}
}

/** The chosen profile. A cookie, so the server can render Home for the right person. */
export const PROFILE_COOKIE = 'spilled_profile';
const LEGACY_PROFILE = 'spilled-profile';

export function getProfileId(): string | null {
	const found = document.cookie.match(/(?:^|; )spilled_profile=([^;]*)/)?.[1];
	if (found) return decodeURIComponent(found);
	try {
		return localStorage.getItem(LEGACY_PROFILE) || null;
	} catch {
		return null;
	}
}

export function setProfileId(id: string | null): void {
	const secure = location.protocol === 'https:' ? '; secure' : '';
	document.cookie = id
		? `${PROFILE_COOKIE}=${encodeURIComponent(id)}; path=/; max-age=31536000; samesite=lax${secure}`
		: `${PROFILE_COOKIE}=; path=/; max-age=0; samesite=lax${secure}`;
	try {
		localStorage.removeItem(LEGACY_PROFILE);
	} catch {
		// Nothing to clean up then.
	}
}
