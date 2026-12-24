export type FitChoice = 'auto' | 'fit' | 'fill' | 'zoom' | 'stretch';

export const FITS: { id: FitChoice; label: string; note?: string }[] = [
	{ id: 'auto', label: 'Auto', note: 'Fills a phone held sideways' },
	{ id: 'fit', label: 'Whole picture' },
	{ id: 'fill', label: 'Fill screen', note: 'Cuts the edges' },
	{ id: 'zoom', label: 'Zoom in', note: 'Removes black bars in the film' },
	{ id: 'stretch', label: 'Stretch', note: 'Changes its shape' }
];

/** Whether the picture fills the screen. By itself only on a touch screen held sideways. */
export const fills = (choice: FitChoice, touch: boolean, landscape: boolean) =>
	choice === 'fill' || (choice === 'auto' && touch && landscape);

/** The same as CSS. */
export const objectFit = (choice: FitChoice, touch: boolean, landscape: boolean) =>
	choice === 'stretch' ? 'fill' : fills(choice, touch, landscape) ? 'cover' : 'contain';
