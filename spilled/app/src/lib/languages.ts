import { spoken } from '../../shared/languages.ts';
import type { Language } from './api/types.ts';

const NAMES: Record<string, string> = {
	cs: 'Czech',
	sk: 'Slovak',
	en: 'English',
	ja: 'Japanese',
	ko: 'Korean',
	de: 'German',
	fr: 'French',
	es: 'Spanish',
	it: 'Italian',
	pl: 'Polish'
};
export const languageName = (id: string) => NAMES[id] ?? id;

/**
 * The language of a subtitle file, from letters and small words only it has. Sources often
 * name none, or "CZ/SK". Undefined when it isn't clear.
 */
export function writtenIn(text: string): string | undefined {
	const words = text.slice(0, 40_000).toLowerCase();
	const count = (of: RegExp) => words.match(of)?.length ?? 0;
	const scores: [string, number][] = [
		['cs', count(/[ěřů]/g)],
		['sk', count(/[ľĺŕôä]|\b(som|nie|ako|čo|keď|sme)\b/g)],
		['en', count(/\b(the|you|and|what|this|that)\b/g)]
	];
	const [[lang, most], [, second]] = scores.sort((a, b) => b[1] - a[1]) as [[string, number], [string, number]];
	return most >= 5 && most > second * 2 ? lang : undefined;
}

/** The language a remembered choice stands for, in whatever words its source used. */
export const spokenIn = (choice: string | null | undefined) => (choice ? spoken(choice).audio : undefined);

export type AudioOption = { id: string; label: string; flag?: string | undefined; note?: string | undefined };

/** A choice of audio in few words: a flag, the language, and what comes with it. */
export function audioOption({ id, label }: Language): AudioOption {
	const { audio, dubbed, subtitled, subtitles } = spoken(label);
	if (!audio && !subtitled) return { id, label };
	const written = subtitles.length ? `${subtitles.map(languageName).join(', ')} subtitles` : 'With subtitles';
	const note = [dubbed && 'Dubbed', subtitled && written].filter(Boolean).join(' · ');
	return { id, label: audio ? languageName(audio) : 'Original', flag: audio, note: note || undefined };
}

/** The same in one line. */
export function audioLine(language: Language): string {
	const { label, note } = audioOption(language);
	return note ? `${label} (${note})` : label;
}
