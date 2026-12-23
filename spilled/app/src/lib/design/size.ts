import { DESKTOP_FROM, LENGTHS, RADII, type Size } from './theme.ts';

/** `on` or `off` when the person chose, so the server can already send the right page. */
export const TV_COOKIE = 'spilled_tv';

/** The browsers built into TVs, and the boxes that plug into one. */
export const isTvBrowser = (userAgent: string) =>
	/Web0S|WebOS|Tizen.*TV|SMART-?TV|SmartTV|Google ?TV|Android TV|\bAFT\w+|BRAVIA|CrKey|HbbTV|NetCast|Viera|AppleTV/i.test(
		userAgent
	);

/** Whether a page is for a TV, from the cookies and the browser's name. */
export function wantsTv(cookies: string, userAgent: string): boolean {
	const chosen = cookies.match(/(?:^|;\s*)spilled_tv=(on|off)/)?.[1];
	return chosen ? chosen === 'on' : isTvBrowser(userAgent);
}

export const isTv = () => document.documentElement.dataset.size === 'tv';

export const currentSize = (): Size =>
	isTv() ? 'tv' : matchMedia(`(min-width: ${DESKTOP_FROM}px)`).matches ? 'desktop' : 'phone';

type Numbers<T> = {
	[K in keyof T]: T[K] extends number | readonly [number, number, number] ? K : never;
}[keyof T];

/** A distance of the theme in this screen's pixels, for what a script moves. */
export function px(name: Numbers<typeof LENGTHS> | Numbers<typeof RADII>): number {
	const value = { ...LENGTHS, ...RADII }[name] as number | readonly number[];
	const size = currentSize();
	const pixels = typeof value === 'number' ? value : value[['phone', 'desktop', 'tv'].indexOf(size)]!;
	return size === 'tv' ? (pixels * innerWidth) / 1920 : pixels;
}
