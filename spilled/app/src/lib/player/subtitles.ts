import { languageName, writtenIn } from '../languages.ts';
import type { Play, SourcePlayer, SubtitleTrack } from '../api/types.ts';

export type SubtitleChoice = { id: string; url: string; lang: string; label: string; note?: string | undefined };

/** `cs`, `sk`, `en` from a label such as "Czech", "CZ/SK" or "English". */
export function subtitleLanguage(label: string): string {
	const l = label.toLowerCase();
	if (l.includes('czech') || l.startsWith('cz') || l.includes('česk') || l.includes('cesk')) return 'cs';
	if (l.includes('slovak') || l.startsWith('sk') || l.includes('sloven')) return 'sk';
	if (l.includes('english') || l.startsWith('en') || l.includes('angl')) return 'en';
	return (l.trim().split(/\s+/)[0] || 'und').slice(0, 3);
}

/** Every track of every player once: subtitles of one can go with the audio of another. */
export function subtitleChoices(
	players: readonly SourcePlayer[],
	play?: Play,
	/** Languages read from the files themselves, by address. They know best. */
	found?: ReadonlyMap<string, string>
): SubtitleChoice[] {
	const seen = new Map<string, SubtitleChoice>();
	const add = (track: SubtitleTrack, host: string) => {
		if (seen.has(track.url)) return;
		const lang = found?.get(track.url) ?? subtitleLanguage(track.label);
		const name = languageName(lang);
		seen.set(track.url, {
			id: track.url,
			url: track.url,
			lang,
			// "CZ" and "Czech" are the same, but "Czech (forced)" says more.
			label: name === lang || /[([]/.test(track.label) ? track.label : name,
			note: host || undefined
		});
	};
	for (const player of players) for (const track of player.subtitles) add(track, player.hostLabel);
	for (const track of play?.subtitles ?? []) add(track, play!.hostLabel);
	return [...seen.values()];
}

/** The track to start with: the remembered language, else what the playing source suggests. */
export function preferredSubtitle(
	choices: readonly SubtitleChoice[],
	play: Play,
	{ off, lang }: { off: boolean; lang: string | null }
): string | null {
	if (off) return null;
	const remembered = lang && choices.find((c) => c.lang === lang);
	if (remembered) return remembered.id;
	return (play.subtitles.find((s) => s.default) ?? play.subtitles[0])?.url ?? null;
}

const ATTEMPTS = 3;
const RETRY_DELAY = 350;
const TIMEOUT = 20_000;

const canRetry = (status: number) => [408, 425, 429].includes(status) || status >= 500;

/** Gets a subtitle file, trying again when the source is still waking up. */
export async function fetchSubtitles(
	url: string,
	signal: AbortSignal,
	fetch: typeof globalThis.fetch = globalThis.fetch,
	delay = RETRY_DELAY
): Promise<string> {
	for (let attempt = 1; ; attempt++) {
		let problem: string;
		try {
			// A failed answer must not come back out of the browser's cache.
			const response = await fetch(url, { signal, cache: attempt === 1 ? 'default' : 'reload' });
			if (response.ok) return asVtt(await response.text());
			problem = `The subtitles did not load (${response.status}).`;
			if (!canRetry(response.status)) throw new SubtitleError(problem);
		} catch (cause) {
			if (signal.aborted || cause instanceof SubtitleError) throw cause;
			problem = 'The subtitles did not load.';
		}
		if (attempt === ATTEMPTS) throw new SubtitleError(problem);
		await new Promise((resolve) => setTimeout(resolve, delay));
		signal.throwIfAborted();
	}
}

export class SubtitleError extends Error {}

/** Some sources send SRT under a VTT name. */
export function asVtt(text: string): string {
	const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
	if (/^WEBVTT/.test(clean)) return clean;
	return `WEBVTT\n\n${clean.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')}`;
}

export type ShownTrack = {
	/** `showing` hands the drawing to the browser, for its own fullscreen player. */
	native(on: boolean): void;
	remove(): void;
};

/**
 * Loads one track onto the video. The page draws the lines itself (`oncues`), so they
 * can sit above the controls and turn with the picture.
 */
export function showSubtitles(
	video: HTMLVideoElement,
	choice: SubtitleChoice,
	on: { cues(lines: string[]): void; error(message: string): void; language?(lang: string): void }
): ShownTrack {
	const abort = new AbortController();
	const track = document.createElement('track');
	track.kind = 'subtitles';
	track.label = choice.label;
	track.srclang = choice.lang;
	// Safari only loads a track it would show on its own.
	track.default = true;
	let blob: string | undefined;
	let native = false;
	const timer = setTimeout(() => fail('The subtitles took too long to load.'), TIMEOUT);

	const mode = () => (track.track.mode = native ? 'showing' : 'hidden');
	const fail = (message: string) => {
		if (abort.signal.aborted) return;
		remove();
		on.error(message);
	};
	const remove = () => {
		abort.abort();
		clearTimeout(timer);
		on.cues([]);
		track.remove();
		if (blob) URL.revokeObjectURL(blob);
	};

	track.addEventListener('load', () => {
		clearTimeout(timer);
		if (!track.track.cues?.length) return fail('This subtitle file is empty.');
		mode();
	});
	track.addEventListener('error', () => fail('The browser could not read these subtitles.'));
	track.track?.addEventListener('cuechange', () => {
		const lines = [...(track.track.activeCues ?? [])].map((cue) => plain((cue as VTTCue).text));
		on.cues(native ? [] : lines);
	});

	fetchSubtitles(choice.url, abort.signal).then(
		(text) => {
			if (abort.signal.aborted) return;
			const lang = writtenIn(text);
			if (lang) {
				track.srclang = lang;
				on.language?.(lang);
			}
			blob = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
			track.src = blob;
			video.append(track);
			// Loading only starts once the track is on.
			mode();
		},
		(cause: unknown) => fail(cause instanceof Error ? cause.message : 'The subtitles did not load.')
	);

	return {
		native(value) {
			native = value;
			if (track.isConnected) mode();
			if (value) on.cues([]);
		},
		remove
	};
}

/** Cue text without its markup. */
export const plain = (text: string) =>
	text
		.replace(/<[^>]*>/g, '')
		.replace(/\{\\[^}]*\}/g, '')
		.replaceAll('&nbsp;', ' ')
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&amp;', '&')
		.trim();
