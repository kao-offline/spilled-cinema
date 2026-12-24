import { describe, expect, it } from 'vitest';
import { spoken } from '../../shared/languages.ts';
import { audioLine, audioOption } from '../../src/lib/languages.ts';

describe('names of languages', () => {
	it.each([
		['English audio + CZ/SK subtitles', 'en', ['cs', 'sk']],
		['english-audio-cz-sk-subtitles', 'en', ['cs', 'sk']],
		['English subtitles', undefined, ['en']],
		['Czech audio', 'cs', []],
		['czech-audio', 'cs', []],
		['CZ dabing', 'cs', []],
		['CZ titulky', undefined, ['cs']],
		['Slovenský dabing', 'sk', []],
		['cs-dub', 'cs', []],
		['cs', 'cs', []],
		['Default', undefined, []]
	])('%s', (name, audio, subtitles) => {
		expect(spoken(name)).toMatchObject({ audio, subtitles });
	});

	it('are short on screen, with a flag', () => {
		expect(audioOption({ id: 'x', label: 'English audio + CZ/SK subtitles' })).toEqual({
			id: 'x',
			label: 'English',
			flag: 'en',
			note: 'Czech, Slovak subtitles'
		});
		expect(audioOption({ id: 'x', label: 'CZ dabing' })).toMatchObject({ label: 'Czech', flag: 'cs', note: 'Dubbed' });
		expect(audioOption({ id: 'x', label: 'Something else' })).toEqual({ id: 'x', label: 'Something else' });
		expect(audioLine({ id: 'x', label: 'English subtitles' })).toBe('Original (English subtitles)');
	});
});

it('reads "EN dab/tit" as English, dubbed or not', () => {
	expect(spoken('EN dab/tit')).toEqual({ audio: 'en', dubbed: false, subtitled: false, subtitles: [] });
	expect(spoken('en-dab-tit').audio).toBe('en');
});
