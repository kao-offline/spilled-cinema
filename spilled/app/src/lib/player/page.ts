import type { Play } from '../api/types.ts';

/** The address of a source's own player, starting at `at` seconds if it can. */
export function pageAddress({ stream, resume }: Play, at: number): string {
	const url = new URL(stream);
	if (resume && at > 0) url.searchParams.set(resume, `${Math.floor(at)}`);
	return url.href;
}

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => (value && typeof value === 'object' ? (value as Fields) : {});

/** Where such a player says it is. Every one has its own words for it. */
export function pageProgress(message: unknown): { time: number; duration: number } | undefined {
	let said = message;
	if (typeof said === 'string') {
		try {
			said = JSON.parse(said);
		} catch {
			return undefined;
		}
	}
	const { type, data, timestamp, duration } = fields(said);
	const answer = (time: unknown, length: unknown) =>
		typeof time === 'number' && typeof length === 'number' && length > 0 ? { time, duration: length } : undefined;
	if (type === 'PLAYER_EVENT') {
		const event = fields(data);
		return answer(event.currentTime, event.duration);
	}
	// MEDIA_DATA lists everything ever watched there, not what is on now.
	if (type === 'MEDIA_DATA') return undefined;
	return answer(timestamp, duration);
}
