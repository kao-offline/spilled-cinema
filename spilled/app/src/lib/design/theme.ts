/**
 * THE file for how Spilled looks and moves. Every colour, type size, distance, radius,
 * shadow, speed and glass value is here and nowhere else; `tests/unit/theme.test.ts` fails
 * when a page or component has one of its own.
 *
 * Three values in a row are for a phone, a computer and a TV. One value is for all three.
 * Numbers are pixels, on a TV those of a screen 1920 wide: a TV that calls itself 960 wide
 * gets half, so it looks the same.
 *
 * In CSS each is a variable of the same name: `card-radius` is `var(--card-radius)`, a type
 * style `head` is the class `type-head`. The names follow the Figma file where it has them
 * (Liquid/Text is `text`, Liquid/Muted is `text-muted`).
 *
 * Node reads this file as it is, so only types that can be left out, and no imports.
 */

/** Phone, computer, TV. */
export type Sized<T> = T | readonly [phone: T, desktop: T, tv: T];
export type Size = 'phone' | 'desktop' | 'tv';

/** From this many pixels on, a screen gets the sizes of a computer. */
export const DESKTOP_FROM = 720;

/* ------------------------------------------------------------------ colours */

export const COLORS = {
	/** Behind everything. Liquid/Base */
	page: '#0d1016',
	/** Around a film. */
	screen: '#000000',

	/** Liquid/Text, Liquid/Muted, Liquid/Soft */
	text: '#ffffff',
	'text-muted': '#edf0f5',
	'text-soft': '#cbd1db',
	/** Text and icons on white. Liquid/Ink */
	ink: '#14161b',

	/** The main button, and the pressed look of it. */
	primary: '#ffffff',
	'primary-hover': '#e4e8ee',

	/** A list of settings, and what waits for a picture. Liquid/Slate */
	panel: 'rgb(23 28 37 / 0.89)',
	slate: '#242730',
	'slate-line': '#373b46',

	divider: 'rgb(255 255 255 / 0.1)',
	/** Under the pointer, and chosen. */
	hover: 'rgb(255 255 255 / 0.07)',
	selected: 'rgb(255 255 255 / 0.13)',
	/** The part of a line that isn't filled, and the part that is. */
	track: 'rgb(255 255 255 / 0.32)',
	fill: '#ffffff',
	/** What has loaded of a film. */
	'loaded-track': 'rgb(255 255 255 / 0.5)',
	'switch-off': 'rgb(255 255 255 / 0.18)',
	/** Around what a keyboard or remote is on. */
	focus: '#ffffff',
	/** Behind an open sheet. */
	veil: 'rgb(6 8 12 / 0.5)'
} as const;

/* --------------------------------------------------------------------- type */

export const FONT = "'DM Sans', 'DM Sans stand-in', system-ui, sans-serif";

export type TypeStyle = {
	size: Sized<number>;
	line: Sized<number>;
	weight: Sized<number>;
	/** In parts of the size. */
	tracking?: number;
};

export const TYPE = {
	/** The name of a film or series over its picture. */
	hero: { size: [50, 74, 98], line: [62, 92, 122], weight: 700, tracking: -0.04 },
	/** The same for a long one. */
	'hero-long': { size: [34, 56, 76], line: [42, 70, 94], weight: 700, tracking: -0.04 },
	/** The name of a page. */
	title: { size: [34, 46, 60], line: [44, 60, 76], weight: 700, tracking: -0.04 },
	/** The same where a form stands at the side. */
	'form-title': { size: [34, 36, 44], line: [44, 46, 58], weight: 700, tracking: -0.04 },
	/** Above a row or a panel. */
	head: { size: [22, 28, 34], line: [30, 36, 44], weight: 700, tracking: -0.035 },
	/** On a picture, and the name of an episode. */
	card: { size: [16, 20, 30], line: [22, 28, 38], weight: 700, tracking: -0.02 },
	/** Buttons. */
	action: { size: [16, 16, 26], line: [22, 22, 34], weight: 700, tracking: -0.01 },
	/** Tabs, and the names of sources. */
	tab: { size: [14, 16, 26], line: [18, 22, 34], weight: 600 },
	/** Things in a list. */
	label: { size: [15, 17, 26], line: [20, 25, 34], weight: [600, 500, 500] },
	/** Sentences. */
	body: { size: [16, 17, 25], line: [22, 25, 36], weight: 500, tracking: -0.01 },
	/** The line about a title. */
	meta: { size: [15, 16, 25], line: [20, 24, 34], weight: [600, 500, 600] },
	/** Under a poster, the value of a setting. */
	small: { size: [13, 15, 24], line: [17, 20, 32], weight: 500 },
	/** Below the icons of the dock. On a computer and a TV they stand beside them. */
	dock: { size: [12, 15, 30], line: [15, 20, 38], weight: 600 },
	/** Subtitles. */
	cue: { size: [19, 30, 46], line: [27, 42, 62], weight: 600 },
	/** What someone types. A phone zooms in on anything below 16. */
	field: { size: [16, 17, 28], line: [22, 25, 36], weight: 500 },
	/** A number to type in somewhere else, and the letter of an account. */
	code: { size: [34, 40, 72], line: [44, 52, 90], weight: 700 }
} as const satisfies Record<string, TypeStyle>;

/* ---------------------------------------------------------------- distances */

/** Sizes that scripts need too, to move things. Only these travel to the browser as numbers. */
export const MOVED = {
	'space-2xl': [32, 32, 48],
	'dock-height': [68, 72, 84],
	'dock-item': [69.2, 119.2, 84],
	'dock-pad': [6, 6, 8],
	/** After scrolling down. A TV doesn't. */
	'dock-small-height': [56, 56, 84],
	'dock-small-item': [52, 54, 84]
} as const satisfies Record<string, Sized<number>>;

/** Text here is CSS as it is, and may use the other names. */
export const LENGTHS = {
	...MOVED,

	/* Steps, for the space inside things. */
	'space-2xs': [4, 4, 6],
	'space-xs': [6, 6, 10],
	'space-s': [8, 8, 12],
	'space-m': [12, 12, 18],
	'space-l': [16, 16, 24],
	'space-xl': [24, 24, 36],

	/* Page */
	'page-margin': [18, 'max(64px, (100vw - 1720px) / 2)', 96],
	/** Where the page's name starts, below the bar at the top. */
	'page-top': [96, 146, 180],
	/** What the dock needs at the end of a page. */
	'page-end': [120, 140, 200],
	/** The end of a page without a dock. */
	'page-end-plain': [48, 64, 96],
	'backdrop-height': [490, 700, 860],
	'section-gap': [46, 56, 72],
	/** The same below tabs that choose what the page shows. */
	'tabs-gap': [26, 34, 44],
	/** From a heading to what it is about. */
	'head-gap': [18, 20, 28],
	'text-width': [560, 640, 960],
	/** Forms and single panels. */
	'form-width': [420, 460, 700],
	/** A form that is the whole page stands at the right, and lower than other pages start. */
	'side-margin': [18, 130, 192],
	'side-top': [208, 189, 230],

	/* Bar at the top */
	'bar-top': [12, 28, 48],
	'bar-back-top': [16, 32, 48],
	'bar-height': [56, 56, 86],
	'logo-width': [83, 104, 154],
	'source-item': [51, 'auto', 'auto'],
	'source-pad': [0, 16, 28],

	/* Buttons */
	'button-height': [52, 52, 78],
	'button-pad': [28, 32, 52],
	'button-width': [148, 148, 222],
	'main-button-width': [184, 218, 327],
	/** Glass buttons beside them: a pill that holds icons, or one round button. */
	'action-height': [56, 56, 84],
	'action-width': [60, 60, 90],
	/** Between the main button and the pill beside it. */
	'action-gap': [13, 18, 27],
	'round-size': [46, 56, 80],
	'small-round-size': [44, 48, 72],
	icon: [22, 22, 32],
	'small-icon': [18, 18, 28],

	/* Tabs */
	'tabs-height': [50, 56, 76],
	'tab-width': [90, 177, 266],
	'tabs-pad': 5,

	/* Dock */
	'dock-edge': [12, 24, 40],
	'dock-radius': ['var(--pill)', 'var(--pill)', 50],
	'dock-icon': [22, 22, 38],
	/** A place in a TV's bar while the remote is in it, with its name. */
	'dock-open': [0, 0, 300],
	/** Between the icon and its name: beside it, and below it. */
	'dock-label-gap': [0, 10, 18],
	'dock-label-drop': [2, 0, 0],

	/* Cards */
	'card-gap': [14, 20, 30],
	'poster-gap': [10, 20, 30],
	/** Between the lines of a page full of posters. */
	'poster-line-gap': [16, 28, 40],
	'still-width': [
		'min(60.8vw, 280px)',
		'max(240px, (100% - 3 * var(--card-gap)) / 4)',
		'calc((100% - 2 * var(--card-gap)) / 3)'
	],
	'poster-width': [
		/** A little of the next one shows that there is more. */
		'calc((100% - 3 * var(--poster-gap)) / 3.3)',
		'max(190px, (100% - 5 * var(--poster-gap)) / 6)',
		'calc((100% - 4 * var(--poster-gap)) / 5)'
	],
	/** Posters of a whole page: as many as fit. */
	'poster-least': ['30%', 190, '18%'],
	'still-least': ['100%', 410, '40%'],
	/** Someone's photo on their page. */
	'portrait-width': [128, 200, 300],
	'caption-gap': [10, 10, 14],
	'card-pad': [15, 20, 34],
	/** A line that shows how far something is. */
	'line-height': [4, 4, 6],
	/** Room around a row for the ring of a card in it. */
	'ring-room': [8, 10, 22],

	/* Lists */
	'list-row': [68, 80, 104],
	'list-pad': [16, 24, 32],
	'list-icon-gap': [14, 20, 24],
	'media-still': [122, 232, 344],
	'media-small-still': [102, 214, 344],
	'media-gap': [14, 32, 32],
	'file-line': [150, 410, 700],
	/** Around a chosen picture, and its check mark. */
	'choice-ring': [4, 4, 6],
	'choice-badge': [40, 40, 60],
	'media-row-pad': [16, 16, 20],
	'switch-width': [50, 50, 75],
	'switch-height': [30, 30, 45],
	'switch-pad': [3, 3, 5],
	avatar: [76, 96, 144],

	/* Sheets and fields */
	'sheet-width': [354, 460, 720],
	'sheet-height': [640, 700, 860],
	'sheet-pad': [18, 26, 40],
	'command-width': [600, 640, 760],
	'command-height': [560, 600, 680],
	/** Settings, over the page: how big, and the list of its parts beside what one of them holds. */
	'popup-width': [600, 980, 1500],
	'popup-height': [760, 680, 880],
	'popup-places': [0, 270, 430],
	'popup-pad': [18, 28, 44],
	'sheet-row': [44, 42, 64],
	'sheet-row-gap': [2, 2, 4],
	'flag-width': [24, 24, 36],
	'menu-row': [52, 52, 82],
	'field-height': [60, 60, 92],
	'field-pad': [18, 20, 32],
	/** The field that the search page is about. */
	'search-height': [58, 76, 104],
	/** The picture of a title found. */
	'search-art': [96, 128, 208],

	/** Short messages: how far from the top, and the picture of what they are about. */
	'notice-top': [10, 100, 60],
	'notice-width': [500, 520, 860],
	'notice-art': [40, 44, 72],

	/* Pictures behind signing in: a wall of them, leaning over. */
	'wall-width': ['175vw', '92vw', '92vw'],
	/** Where its middle is. */
	'wall-middle': ['50%', '30%', '30%'],
	/** On a phone the form goes down as far as it fits, and leaves the rest to the pictures. */
	'wall-top': ['clamp(236px, 100svh - 428px, 470px)', 189, 230],
	'wall-height': ['calc(var(--wall-top) + 122px)', '100vh', '100vh'],
	'wall-row': [124, '21vh', '21vh'],
	'wall-gap': [12, 22, 28],

	/* Home and the pages of titles */
	'home-height': [585, 900, 1080],
	'home-top': [270, 188, 206],
	'home-width': [354, 714, 1070],
	'title-height': [534, 690, 840],
	'title-top': [216, 250, 300],
	'home-text-width': [354, 600, 760],
	/** Around the dots between year, length and genre. */
	'fact-gap': [12, 14, 20],
	'hero-gap': [28, 32, 44],
	'logo-art-height': [96, 132, 190],

	/* Player */
	'player-play': [78, 94, 141],
	'player-seek': [54, 66, 99],
	'player-gap': [22, 48, 48],
	'player-option': [54, 71, 107],
	'player-options-height': [60, 60, 90],
	'player-foot': [24, 32, 48],
	/** The same on a phone that lies on its side. */
	'player-small-option': 46,
	'player-small-options': 52,
	'player-small-round': 48,
	'player-small-play': 76,
	'player-small-seek': 54,
	'player-small-gap': 26,
	'player-small-top': 18,
	'player-small-side': 28,
	/** From the row of options up to the film's name. */
	'player-name-foot': [92, 81, 112],
	/** And up to "Skip intro", which has no room beside the name on a phone. */
	'player-offer-foot': [164, 81, 112],
	/** And up to subtitles, while the controls show. */
	'player-cue-foot': [236, 164, 216],
	/** Subtitles that someone wants higher, the space around them, and the sample of them. */
	'cue-raise': [48, 96, 144],
	'cue-pad': '0.08em 0.36em',
	'cue-sample': [84, 104, 156],
	'timeline-height': [6, 6, 9],
	'timeline-knob': [16, 16, 24],
	/** The next episode, in a corner of the screen. */
	'next-width': [354, 620, 760],
	'next-art': [306, 408, 474],
	'next-foot': [30, 58, 58],
	'next-button': [138, 174, 222],

	/* Remote control */
	'pad-size': [282, 320, 480],
	'pad-ok': [112, 128, 190],
	'pad-icon': [32, 34, 50],
	'qr-size': [220, 240, 360]
} as const satisfies Record<string, Sized<number | string>>;

export const RADII = {
	pill: 999,
	'card-radius': [18, 18, 38],
	'poster-radius': [14, 16, 24],
	'still-radius': [14, 14, 22],
	'panel-radius': [20, 28, 40],
	'option-radius': [14, 16, 24],
	'flag-radius': [3, 3, 5],
	'sheet-radius': [28, 32, 48],
	'field-radius': [22, 24, 36],
	'search-radius': [29, 38, 52]
} as const satisfies Record<string, Sized<number>>;

/** The white line around what a keyboard or remote is on. */
export const FOCUS = {
	'focus-width': [2, 2, 5],
	'focus-gap': [3, 3, 8]
} as const satisfies Record<string, Sized<number>>;

/** CSS that isn't a length. */
export const OTHER = {
	/** Whether a poster in a row has its name below it. */
	'poster-caption': ['none', 'grid', 'grid'],
	/** How far the wall behind signing in leans, and how it fades into the page. */
	'wall-lean': ['-12deg', '-16deg', '-16deg'],
	'wall-fade': [
		'linear-gradient(to bottom, rgb(13 16 22 / 0.6), transparent 30%, transparent 44%, var(--page) 95%)',
		'linear-gradient(to bottom, rgb(13 16 22 / 0.7), transparent 22%), linear-gradient(to right, transparent 36%, var(--page) 62%)',
		'linear-gradient(to bottom, rgb(13 16 22 / 0.7), transparent 22%), linear-gradient(to right, transparent 36%, var(--page) 60%)'
	],
	/** The dock's icon stands above its name, or beside it. */
	'dock-flow': ['column', 'row', 'row'],
	/** Names of sources in the bar. A phone has room for the icons. */
	'source-name': ['none', 'inline', 'inline'],
	/** Languages of an episode, and its download button. A phone has both on the player. */
	'episode-more': ['none', 'flex', 'flex'],
	/** How many lines of text a title gets, and whether Home shows them. */
	'hero-lines': [4, 4, 3],
	'home-text': ['none', '-webkit-box', 'none'],
	'icon-stroke': [1.65, 1.65, 1.9],
	/* Subtitles, as someone chose them in `player/cue-style.ts`. Sizes go times the usual one. */
	'cue-small': 0.78,
	'cue-normal': 1,
	'cue-large': 1.28,
	'cue-huge': 1.6,
	'cue-white': 'rgb(255 255 255)',
	'cue-grey': 'rgb(200 204 212)',
	'cue-yellow': 'rgb(255 226 92)',
	'cue-green': 'rgb(142 240 160)',
	'cue-cyan': 'rgb(140 220 255)',
	'cue-back-none': 'transparent',
	'cue-back-soft': 'rgb(0 0 0 / 0.55)',
	'cue-back-solid': 'rgb(0 0 0)',
	'cue-scene': 'linear-gradient(120deg, rgb(74 88 110), rgb(150 128 110))',
	/** How much a picture with black bars in it grows. */
	'player-zoom': 1.33
} as const satisfies Record<string, Sized<number | string>>;

export const SHADOWS = {
	/** Under glass that floats. */
	float: '0 10px 30px rgb(0 0 0 / 0.28), 0 1px 3px rgb(0 0 0 / 0.22)',
	/** Around text on glass and on pictures. */
	'text-shadow': '0 0 5px rgb(0 0 0 / 0.35)',
	'cue-edge-shadow': '0 0 4px rgb(0 0 0 / 0.9), 0 1px 12px rgb(0 0 0 / 0.7)',
	'cue-edge-outline':
		'1.5px 0 rgb(0 0 0), -1.5px 0 rgb(0 0 0), 0 1.5px rgb(0 0 0), 0 -1.5px rgb(0 0 0), 1px 1px rgb(0 0 0), -1px 1px rgb(0 0 0), 1px -1px rgb(0 0 0), -1px -1px rgb(0 0 0)',
	'cue-edge-none': 'none'
} as const;

/* -------------------------------------------------------------------- shade */

/** How dark a picture gets under text, from its top (0) to its bottom (1): place, then dark. */
export type Shade = readonly (readonly [at: number, dark: number])[];

const TITLE_SHADE = [
	[0, 0.56],
	[0.19, 0.25],
	[0.38, 0.66],
	[0.68, 0.88],
	[1, 1]
] as const;

export const SHADES = {
	/** Home. */
	home: [
		[
			[0, 0.64],
			[0.24, 0.15],
			[0.4, 0.4],
			[0.54, 0.76],
			[0.71, 0.66],
			[1, 1]
		],
		[
			[0, 0.64],
			[0.2, 0.15],
			[0.4, 0.21],
			[0.6, 0.67],
			[0.8, 0.85],
			[1, 1]
		],
		[
			[0, 0.64],
			[0.2, 0.15],
			[0.4, 0.21],
			[0.6, 0.67],
			[0.8, 0.85],
			[1, 1]
		]
	],
	/** A film or series. */
	title: [TITLE_SHADE, TITLE_SHADE, TITLE_SHADE],
	/** Any other page: only a hint of a picture. */
	page: [
		[
			[0, 0.55],
			[0.23, 0.52],
			[0.56, 0.74],
			[1, 1]
		],
		[
			[0, 0.55],
			[0.23, 0.52],
			[0.56, 0.74],
			[1, 1]
		],
		[
			[0, 0.55],
			[0.23, 0.52],
			[0.56, 0.74],
			[1, 1]
		]
	],
	/** A film while its controls show. */
	player: [
		[
			[0, 0.56],
			[0.34, 0.08],
			[0.5, 0.21],
			[0.66, 0.08],
			[1, 0.86]
		],
		[
			[0, 0.56],
			[0.34, 0.08],
			[0.5, 0.21],
			[0.66, 0.08],
			[1, 0.86]
		],
		[
			[0, 0.56],
			[0.34, 0.08],
			[0.5, 0.21],
			[0.66, 0.08],
			[1, 0.86]
		]
	],
	/** A still with its name on it. */
	card: [
		[
			[0.28, 0],
			[0.7, 0.64],
			[1, 0.94]
		],
		[
			[0.28, 0],
			[0.7, 0.64],
			[1, 0.94]
		],
		[
			[0.28, 0],
			[0.7, 0.64],
			[1, 0.94]
		]
	]
} as const satisfies Record<string, readonly [phone: Shade, desktop: Shade, tv: Shade]>;

/** Home on a wide screen is also darker on the side with the text: from left (0) to right (1). */
export const SIDE_SHADE = [
	[0.26, 0],
	[0.56, 0.54],
	[1, 0.44]
] as const satisfies Shade;

/* ------------------------------------------------------------------- motion */

/** Stiffness and damping of a spring that weighs 1. */
export type SpringFeel = readonly [stiffness: number, damping: number];

export const SPRINGS = {
	/** Under a finger. */
	press: [540, 32],
	/** Let go: swings once. */
	release: [320, 17],
	/** The droplet of the dock and the tabs, and the tail it drags. */
	droplet: [380, 28],
	tail: [170, 22],
	/** Sheets and search. */
	open: [320, 30],
	/** The dock when the page scrolls. */
	scroll: [420, 34],
	/** Light and colour. */
	calm: [190, 26]
} as const satisfies Record<string, SpringFeel>;

/** How much a button grows under a finger. */
export const SWELL = 0.035;

/** For what CSS moves by itself. */
export const TIMES = {
	/** With less motion, everything takes this long and only fades. */
	fast: '90ms',
	quick: '160ms',
	calm: '320ms',
	/** The skeleton's light. */
	wait: '1600ms',
	/** One turn of a spinner. */
	turn: '900ms',
	/** The wall behind signing in: a row once around. */
	drift: '110s',
	ease: 'cubic-bezier(0.2, 0.8, 0.2, 1)'
} as const;

/** How far things come from, in pixels: a page that slides in, and something that rises. */
export const MOVES = { 'page-from': 28, rise: 12 } as const;

/* -------------------------------------------------------------------- glass */

/**
 * The seven numbers of Figma's Glass effect, as in the_race_team's `glass.ts`, so a value
 * means the same in a design and here.
 *
 * The user wants glass cleaner, dimmer and easier to read, and not clearer. So the dark in
 * it never goes away, what lies behind is dimmed, and its colours and shine are faint.
 */
export interface GlassSettings {
	/** Where the light comes from, in degrees. */
	angle: number;
	refraction: number;
	depth: number;
	dispersion: number;
	frost: number;
	splay: number;
}

export const GLASS: GlassSettings = {
	angle: -45,
	refraction: 80,
	depth: 20,
	dispersion: 25,
	frost: 4,
	splay: 0
};

export const LOOK = {
	/** The dark that is mixed into the glass, sRGB 0-255. */
	tint: [8, 11, 17],
	/** How much of it, at the least. More over bright pictures: see `tintFor`. */
	clearest: 0.5,
	/** Over text of the page, which must not read through a label. */
	overText: 0.96,
	/** And how much that text is blurred, in pixels. */
	overTextBlur: 12,
	/** How long it stays so after the last word, in milliseconds. Else it would flicker while scrolling. */
	overTextStays: 500,
	/** Blur of a sheet, which holds text itself. */
	sheetBlur: 18,
	/** Glass on the plain page has nothing to bend: this much dark is enough. */
	flat: 0.4,
	/** Contrast of white text with what is behind it. The accessibility rules ask for 4.5, or 7 at best. */
	contrast: 7,
	/** What is left of the light behind the glass. */
	dimmed: 0.72,
	/** How white the selected place in a row is. */
	highlight: 0.2,
	/** The rim: where the light meets it, just past that, and where it leaves on the far side. */
	rim: [0.72, 0.18, 0.5],
	/** How thick the rim is, in pixels. */
	edge: 1.25,
	/** The faint colours beside the rim: how strong, and which. */
	fringe: 0.06,
	fringeColors: ['103 232 249', '244 114 182'],
	/** Light on the side that faces the lamp. */
	sheen: 0.06,
	/** Under a finger: how strong, and how wide in pixels. */
	glow: 0.32,
	glowSize: 90,
	/** The solid level has no picture behind it. */
	solid: [28, 30, 38]
} as const;
