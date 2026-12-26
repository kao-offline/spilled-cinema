import type { Segment } from '../api/types.ts';

export type SkipOffer = { label: string; to: number | 'next' };

/** Segments this close together are skipped in one go. */
const JOIN = 8;

const opening = (s: Segment) => s.type === 'intro' || s.type === 'recap';

/** What the skip button offers at this moment, if anything. */
export function skipOffer(
	segments: readonly Segment[],
	time: number,
	hasNext: boolean
): SkipOffer | undefined {
	const now = segments.find((s) => time >= s.start && (s.end == null || time < s.end - 1));
	if (!now) return undefined;
	if (!opening(now)) {
		if (hasNext) return { label: 'Next episode', to: 'next' };
		return now.end == null ? undefined : { label: 'Skip credits', to: now.end };
	}
	if (now.end == null) return undefined;

	// A recap and an intro back to back, in either order.
	let end = now.end;
	const types = new Set([now.type]);
	for (let grew = true; grew; ) {
		grew = false;
		for (const s of segments) {
			if (!opening(s) || s.end == null || s.start > end + JOIN || s.end <= end) continue;
			end = s.end;
			types.add(s.type);
			grew = true;
		}
	}
	const label =
		types.size > 1 ? 'Skip recap & intro' : now.type === 'intro' ? 'Skip intro' : 'Skip recap';
	return { label, to: end };
}
