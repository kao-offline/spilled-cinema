/**
 * What sources mean by names such as "CZ dabing" or "English audio + CZ/SK subtitles".
 * Shared: the pages show it, and the server sends the right source for a chosen language.
 */
export type Spoken = {
	/** The language people speak, when the name says so. */
	audio: string | undefined;
	dubbed: boolean;
	/** Whether it has subtitles, and in which languages. */
	subtitled: boolean;
	subtitles: string[];
};

const WORDS: [string, RegExp][] = [
	['cs', /\b(cz|cs|czech|cesk\w*|cestin\w*)\b/],
	['sk', /\b(sk|slovak|slovensk\w*|slovencin\w*)\b/],
	['en', /\b(en|eng|english|anglick\w*|anglictin\w*)\b/],
	['ja', /\b(jp|ja|jap|japanese|japonsk\w*)\b/],
	['ko', /\b(ko|kr|korean|korejsk\w*)\b/],
	['de', /\b(de|ger|german|nemeck\w*)\b/],
	['fr', /\b(fr|french|francouzsk\w*)\b/],
	['es', /\b(es|spanish|spanelsk\w*)\b/],
	['it', /\b(it|italian|italsk\w*)\b/],
	['pl', /\b(pl|polish|polsk\w*)\b/]
];
export const LANGUAGES: Record<string, string> = {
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
const SHORT: Record<string, string> = { cs: 'CZ', sk: 'SK', en: 'EN' };
const DUBBED = /\b(dab\w*|dub\w*)\b/;
const SUBTITLED = /\b(tit\w*|sub\w*)\b/;

const named = (text: string) => WORDS.filter(([, word]) => word.test(text)).map(([id]) => id);

/** Works for a label and for the id made of one. */
export function spoken(name: string): Spoken {
	const text = name
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[-_]+/g, ' ');
	// First what is spoken, then what is written: "English audio + CZ/SK subtitles".
	const [first = '', ...others] = text.split(/\+|\bwith\b|(?<=\b(?:audio|dabing|dubbing|dub)\b)/);
	const rest = others.join(' ');
	// "EN dab/tit" is a heading for either: all it says is the language.
	const either = DUBBED.test(first) && SUBTITLED.test(first);
	const onlyWritten = !either && SUBTITLED.test(first);
	const subtitled = onlyWritten || SUBTITLED.test(rest);
	return {
		audio: onlyWritten ? undefined : named(first)[0],
		dubbed: !either && DUBBED.test(text),
		subtitled,
		subtitles: onlyWritten ? named(first) : subtitled ? named(rest) : []
	};
}

/**
 * "CZ titulky" only says what is written. Such a source has the voices the film was made
 * with, so with its original language the name can say both.
 */
export function withOriginal(name: string, original: string | null | undefined): string {
	const { audio, subtitled, subtitles } = spoken(name);
	const voices = original ? LANGUAGES[original] : undefined;
	if (!voices || audio || !subtitled) return name;
	const written = subtitles.map((id) => SHORT[id] ?? LANGUAGES[id]).join('/');
	return `${voices} audio + ${written ? `${written} ` : ''}subtitles`;
}
