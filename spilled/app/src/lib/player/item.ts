import {
	actions,
	reads,
	type Play,
	type Progress,
	type Title,
	type TitleRef
} from '../api/index.ts';
import {
	episodeLabel,
	flatEpisodes,
	nextEpisode,
	progressKey,
	watched
} from '../api/format.ts';
import { getPref, setPref } from '../prefs.ts';
import type { Item, Memory, PlayRequest } from './engine.ts';
import { preloadHls } from './stream.ts';

const KEYS = { lang: 'spilled-lang', subs: 'spilled-subs', subsLang: 'spilled-subs-lang' } as const;
export const memory: Memory = {
	get: (key) => getPref(KEYS[key]),
	set: (key, value) => setPref(KEYS[key], value)
};

/** Stream addresses go stale quickly, so a head start is only good for this long. */
const WARM_FOR = 45_000;
type Warm = { play: Promise<Play>; until: number };
const warm = new Map<string, Warm>();

const warmKey = (ref: TitleRef, code: string, lang: string | null) =>
	`${progressKey(ref.provider, ref.kind, ref.slug, code)}?${lang ?? ''}`;

/** Someone is about to press play: start looking for a source now. */
export function warmPlay(ref: TitleRef, code: string): void {
	void preloadHls().catch(() => {});
	const lang = memory.get('lang');
	const key = warmKey(ref, code, lang);
	const now = Date.now();
	for (const [old, { until }] of warm) if (until < now) warm.delete(old);
	if (warm.has(key)) return;
	const play = actions.play(ref, code, { lang });
	warm.set(key, { play, until: now + WARM_FOR });
	play.catch(() => warm.delete(key));
}

function findPlay(ref: TitleRef, code: string, request: PlayRequest, signal: AbortSignal) {
	if (!request.source && !request.skip?.length) {
		const key = warmKey(ref, code, request.lang ?? null);
		const ready = warm.get(key);
		// Used once: after a failure it must be asked again.
		warm.delete(key);
		if (ready && ready.until > Date.now()) return ready.play;
	}
	return actions.play(ref, code, request, signal);
}

/** Waits for a query and passes its error on. */
async function answer<T>(query: { ready: Promise<void>; data?: T; error?: Error }): Promise<T> {
	await query.ready;
	if (query.data === undefined) throw query.error ?? new Error('Nothing came back.');
	return query.data;
}

/** An episode or film from a source. */
export function sourceItem(
	ref: TitleRef,
	code: string,
	{ title, progress, source }: { title: Title | undefined; progress: Progress | undefined; source?: string | undefined }
): Item {
	return {
		key: progressKey(ref.provider, ref.kind, ref.slug, code),
		resume: progress && !watched(progress) ? progress.t : 0,
		source,
		hasNext: Boolean(nextEpisode(title, code)),
		play: (request, signal) => findPlay(ref, code, request, signal),
		players: async () => (await answer(reads().players(ref, code))).players,
		segments: async () => (await answer(reads().skips(ref, code))).segments
	};
}

/** A finished download, on the server or on this device. */
export function fileItem(
	key: string,
	{ url, label, captions, resume }: { url: string; label: string; captions?: string; resume: number }
): Item {
	const language = { id: '', label: '' };
	return {
		key,
		resume,
		hasNext: false,
		single: true,
		play: async () => ({
			id: 'file',
			stream: url,
			kind: 'file',
			host: 'file',
			hostLabel: label,
			language,
			languages: [],
			subtitles: captions ? [{ label: 'Subtitles', url: captions, default: true }] : []
		})
	};
}

/** What is saved about a position, enough to show it in "Up next" without the title. */
export function progressEntry(
	ref: TitleRef,
	code: string,
	title: Title | undefined,
	t: number,
	d: number
): Progress {
	const at = flatEpisodes(title).find((e) => e.episode.code === code);
	return {
		provider: ref.provider,
		kind: ref.kind,
		slug: ref.slug,
		tmdbId: title?.meta?.tmdbId || undefined,
		code,
		title: title?.title,
		poster: title?.meta?.backdrop ?? title?.meta?.poster ?? title?.poster,
		label: at && ref.kind === 'series' ? episodeLabel(at) : undefined,
		episode: at?.episode.title,
		t,
		d,
		at: Date.now()
	};
}
