import { getPref, setPref } from '../prefs.ts';

/**
 * Every key passes here first. Buttons of a remote that someone set up in this browser become the
 * keys Spilled knows, and while a remote is being set up nothing else hears them.
 */

/** Which key a button stands for, by `keyId`. */
export type KeyMap = Record<string, string>;

/** Some remotes send keys without a name, only a number. */
export const keyId = (event: KeyboardEvent) =>
	event.key && event.key !== 'Unidentified' ? `key:${event.key}` : `code:${event.keyCode}`;

let map: KeyMap = {};
let taker: ((event: KeyboardEvent) => void) | undefined;
/** The last button may still be held when nobody takes the keys any more. */
let quietUntil = 0;
const QUIET = 400;

function read(): KeyMap {
	try {
		return JSON.parse(getPref('spilled-keys') ?? '{}') as KeyMap;
	} catch {
		return {};
	}
}

export const hasKeys = () => Object.keys(read()).length > 0;

export function keepKeys(keys: KeyMap | null): void {
	map = keys ? { ...map, ...keys } : {};
	setPref('spilled-keys', keys ? JSON.stringify(map) : null);
}

/** Hands every key to `take` alone, until the function it gives back is called. */
export function takeKeys(take: (event: KeyboardEvent) => void): () => void {
	taker = take;
	return () => {
		if (taker !== take) return;
		taker = undefined;
		quietUntil = performance.now() + QUIET;
	};
}

function stop(event: KeyboardEvent): void {
	event.preventDefault();
	event.stopImmediatePropagation();
}

function down(event: KeyboardEvent): void {
	if (!event.isTrusted) return;
	if (taker) {
		stop(event);
		return taker(event);
	}
	if (event.repeat && performance.now() < quietUntil) {
		quietUntil = performance.now() + QUIET;
		return stop(event);
	}
	const key = map[keyId(event)];
	if (!key || event.ctrlKey || event.metaKey || event.altKey) return;
	const target = document.activeElement ?? document.body;
	// Letters are for typing there.
	if (event.key.length === 1 && target.matches('input:not([type="range"]), textarea')) return;
	stop(event);
	const same = new KeyboardEvent('keydown', { key, repeat: event.repeat, bubbles: true, cancelable: true });
	// Only a real Enter presses what has the focus.
	if (target.dispatchEvent(same) && key === 'Enter' && !event.repeat) (target as HTMLElement).click();
}

/** Space presses a button when it is let go. */
function up(event: KeyboardEvent): void {
	if (taker || map[keyId(event)]) stop(event);
}

/** Has to come before anything else listens. */
export function listenToKeys(): void {
	map = read();
	addEventListener('keydown', down, { capture: true });
	addEventListener('keyup', up, { capture: true });
}
