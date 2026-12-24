import type { Attachment } from 'svelte/attachments';

/** What a picture is for. Decides which sizes the browser may pick from. */
export type ImageRole = 'poster' | 'poster-large' | 'banner' | 'hero' | 'still' | 'face' | 'logo';

const WIDTHS: Record<ImageRole, readonly number[]> = {
	poster: [185, 342, 500],
	'poster-large': [342, 500, 780],
	banner: [300, 780],
	hero: [780, 1280, 1920],
	still: [300, 780],
	face: [185],
	logo: [500]
};

/** The size in a TMDB image path. Any host, so test artwork can be local. */
const TMDB_SIZE = /\/t\/p\/(?:w\d+|original)\//;
const proxied = (url: string) => `/api/image?url=${encodeURIComponent(url)}`;

export type Artwork = { src: string; srcset?: string };

const isTmdb = (url: string) =>
	url.startsWith('https://image.tmdb.org/') || (url.startsWith('/') && TMDB_SIZE.test(url));

/**
 * Where to load a picture from. TMDB pictures come straight from TMDB in the size
 * that fits; pictures on other hosts go through the server.
 */
export function artwork(url: string | null | undefined, role: ImageRole): Artwork | undefined {
	if (!url) return undefined;
	if (isTmdb(url) && TMDB_SIZE.test(url)) {
		const at = (width: number) => url.replace(TMDB_SIZE, `/t/p/w${width}/`);
		const widths = WIDTHS[role];
		const src = at(widths[Math.min(1, widths.length - 1)]!);
		return widths.length > 1
			? { src, srcset: widths.map((w) => `${at(w)} ${w}w`).join(', ') }
			: { src };
	}
	if (url.startsWith('/')) return { src: url };
	return { src: proxied(url) };
}

/** Set after the first TMDB picture that only loaded through the server. */
let tmdbBlocked = false;

/**
 * Loads a TMDB picture through the server when the visitor's network blocks TMDB.
 * Also catches pictures that failed before the page came alive.
 */
export const imageFallback: Attachment<HTMLImageElement> = (img) => {
	const retry = () => {
		const direct = img.currentSrc || img.src;
		if (!direct.startsWith('https://image.tmdb.org/')) return;
		img.removeAttribute('srcset');
		img.src = proxied(direct);
		img.addEventListener('load', () => (tmdbBlocked = true), { once: true });
	};
	img.addEventListener('error', retry);
	if ((img.complete && img.naturalWidth === 0 && img.currentSrc) || tmdbBlocked) retry();
	return () => img.removeEventListener('error', retry);
};
