import { goto } from '$app/navigation';
import { actions, type RemoteSession } from '../api/index.ts';
import { getPref, setPref } from '../prefs.ts';
import { isTv } from '../design/size.ts';
import { moveFocus, type Direction } from './spatial.ts';
import { hideDock, step, tvDock } from './tv.svelte.ts';

/** What a phone or infrared remote can ask for. */
export type RemoteAction =
	| Direction
	| 'confirm'
	| 'back'
	| 'home'
	| 'playPause'
	| 'fullscreen'
	| 'mute'
	| 'captions'
	| 'volumeUp'
	| 'volumeDown'
	| 'seekBack'
	| 'seekForward'
	| 'next';

/** Takes an action first when something is open that wants it, such as the player. */
export type RemoteTarget = (action: RemoteAction) => boolean;
const targets: RemoteTarget[] = [];

export function remoteTarget(target: RemoteTarget): () => void {
	targets.unshift(target);
	return () => void targets.splice(targets.indexOf(target), 1);
}

const DIRECTIONS: readonly string[] = ['up', 'down', 'left', 'right'] satisfies Direction[];

export function runRemoteAction(action: RemoteAction): void {
	if (targets.some((target) => target(action))) return;
	if (DIRECTIONS.includes(action)) (isTv() ? step : moveFocus)(action as Direction);
	else if (action === 'confirm') (document.activeElement as HTMLElement | null)?.click();
	else if (action === 'back') tvDock.open ? hideDock() : history.back();
	else if (action === 'home') void goto('/');
}

/** Listens for a paired remote. The browser reconnects on its own. */
export function listenToRemote(token: string): () => void {
	const events = new EventSource(`/api/remote/events?token=${encodeURIComponent(token)}`);
	events.addEventListener('command', (event) => {
		const command = JSON.parse((event as MessageEvent<string>).data) as
			| { kind: 'action'; action: RemoteAction }
			| { kind: 'text'; text: string };
		if (command.kind === 'action') runRemoteAction(command.action);
		else void goto(`/search?q=${encodeURIComponent(command.text)}`, { replace: true, reset: false });
	});
	return () => events.close();
}

/** Lets this account's phones control this screen. Every screen and phone of an account shares one pairing. */
export async function pairScreen({ fresh = false } = {}): Promise<RemoteSession> {
	const session = await actions.pairRemote(fresh);
	rememberToken(session.token);
	stop?.();
	stop = listenToRemote(session.token);
	return session;
}
let stop: (() => void) | undefined;

export const pairedToken = () => getPref('spilled-remote');
export const rememberToken = (token: string | null) => setPref('spilled-remote', token);

export type RemoteState = {
	title: string;
	episode: string;
	playing: boolean;
	time: number;
	duration: number;
};

/** Tells the phone what is on. */
export function reportToRemote(state: RemoteState): void {
	const token = pairedToken();
	if (!token) return;
	void fetch(`/api/remote/state?token=${encodeURIComponent(token)}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(state)
	}).catch(() => {});
}
