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
const languageName = (id: string) => NAMES[id] ?? id;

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
