/**
 * The helper in `spilled/ir`, on a TV computer with an infrared receiver. It hears any remote, also
 * one whose buttons are no keys yet, and makes keys of them.
 */
const HELPER = 'http://127.0.0.1:8766';
/** It is on this very computer: when it is there, it answers at once. */
const WAIT = 1500;

export type Press = { code: string; protocol: string };
export type InfraredStatus = { receiver: boolean; learned: number };

async function ask(path: string, init: RequestInit = {}, wait = WAIT): Promise<InfraredStatus> {
	const answer = await fetch(HELPER + path, { ...init, signal: AbortSignal.timeout(wait) });
	if (!answer.ok) throw new Error(`The receiver answered ${answer.status}`);
	return (await answer.json()) as InfraredStatus;
}

/** Nothing when there is no receiver here. */
export const infrared = () =>
	ask('/').then(
		(status) => (status.receiver ? status : undefined),
		() => undefined
	);
/** Loading them takes a moment. */
export const keepButtons = (buttons: Record<string, Press>) =>
	ask('/keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(buttons) }, 10_000);
export const forgetButtons = () => ask('/keys', { method: 'DELETE' }, 10_000);

/** Hears single presses until it is closed. `onready` when it can, `onlost` when it can't any more. */
export function hearPresses(on: { ready(): void; press(press: Press): void; lost(): void }): () => void {
	const events = new EventSource(`${HELPER}/learn`);
	const close = () => {
		clearTimeout(timer);
		events.close();
	};
	const lost = () => {
		close();
		on.lost();
	};
	const timer = setTimeout(lost, WAIT);
	events.onopen = () => {
		clearTimeout(timer);
		on.ready();
	};
	events.onmessage = ({ data }) => on.press(JSON.parse(data as string) as Press);
	events.onerror = lost;
	return close;
}
