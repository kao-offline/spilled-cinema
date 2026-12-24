/** How subtitles look. The values themselves are in the theme. */
export const CUE_CHOICES = {
	size: [
		{ id: 'small', label: 'Small' },
		{ id: 'normal', label: 'Normal' },
		{ id: 'large', label: 'Large' },
		{ id: 'huge', label: 'Very large' }
	],
	color: [
		{ id: 'white', label: 'White' },
		{ id: 'grey', label: 'Grey' },
		{ id: 'yellow', label: 'Yellow' },
		{ id: 'green', label: 'Green' },
		{ id: 'cyan', label: 'Light blue' }
	],
	back: [
		{ id: 'none', label: 'None' },
		{ id: 'soft', label: 'See-through' },
		{ id: 'solid', label: 'Black' }
	],
	edge: [
		{ id: 'shadow', label: 'Shadow' },
		{ id: 'outline', label: 'Outline' },
		{ id: 'none', label: 'None' }
	],
	place: [
		{ id: 'low', label: 'Bottom' },
		{ id: 'raised', label: 'Higher' },
		{ id: 'top', label: 'Top' }
	]
} as const;

export type CuePart = keyof typeof CUE_CHOICES;
export type CueStyle = { [K in CuePart]: (typeof CUE_CHOICES)[K][number]['id'] };

export const CUE_PARTS: { id: CuePart; label: string }[] = [
	{ id: 'size', label: 'Size' },
	{ id: 'color', label: 'Color' },
	{ id: 'back', label: 'Background' },
	{ id: 'edge', label: 'Edge' },
	{ id: 'place', label: 'Position' }
];
export const PLAIN_CUES: CueStyle = { size: 'normal', color: 'white', back: 'none', edge: 'shadow', place: 'low' };

/** From what was kept, leaving out what isn't a choice any more. */
export function readCues(kept: string | null): CueStyle {
	const style: Record<string, string> = { ...PLAIN_CUES };
	for (const pair of kept?.split(' ') ?? []) {
		const [part = '', id] = pair.split(':');
		if (part in CUE_CHOICES && CUE_CHOICES[part as CuePart].some((choice) => choice.id === id)) style[part] = id!;
	}
	return style as CueStyle;
}
/** Only what differs from the usual, or `null`. */
export const writeCues = (style: CueStyle) =>
	CUE_PARTS.filter(({ id }) => style[id] !== PLAIN_CUES[id])
		.map(({ id }) => `${id}:${style[id]}`)
		.join(' ') || null;

/** What each choice is in the theme. */
export const CUE_LOOK: { [K in Exclude<CuePart, 'place'>]: Record<CueStyle[K], string> } = {
	size: { small: 'var(--cue-small)', normal: 'var(--cue-normal)', large: 'var(--cue-large)', huge: 'var(--cue-huge)' },
	color: {
		white: 'var(--cue-white)',
		grey: 'var(--cue-grey)',
		yellow: 'var(--cue-yellow)',
		green: 'var(--cue-green)',
		cyan: 'var(--cue-cyan)'
	},
	back: { none: 'var(--cue-back-none)', soft: 'var(--cue-back-soft)', solid: 'var(--cue-back-solid)' },
	edge: { shadow: 'var(--cue-edge-shadow)', outline: 'var(--cue-edge-outline)', none: 'var(--cue-edge-none)' }
};
