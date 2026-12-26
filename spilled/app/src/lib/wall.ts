import type { LibraryItem, WallTitle } from './api/types.ts';
import { getPref, setPref } from './prefs.ts';

/**
 * Pictures of the library of everyone who signed in on this device, for the page where they do
 * it again. Kept here and never asked of the server: it would tell anyone who types a name
 * whether that account exists and what it watches.
 */
type Walls = Record<string, WallTitle[]>;
const MOST_TITLES = 42;
const MOST_PEOPLE = 6;

function walls(): Walls {
	try {
		const kept: unknown = JSON.parse(getPref('spilled-walls') ?? '{}');
		return kept && typeof kept === 'object' && !Array.isArray(kept) ? (kept as Walls) : {};
	} catch {
		return {};
	}
}

export function rememberWall(login: string, list: readonly LibraryItem[]): void {
	const titles = list
		.flatMap(({ bannerLogo, poster }) => (bannerLogo || poster ? [{ banner: bannerLogo, poster }] : []))
		.slice(0, MOST_TITLES);
	const name = login.toLowerCase();
	const { [name]: _, ...others } = walls();
	const kept = Object.entries(others).slice(0, MOST_PEOPLE - 1);
	setPref('spilled-walls', JSON.stringify(Object.fromEntries(titles.length ? [[name, titles], ...kept] : kept)));
}

/** Of a name as it is typed, also with its server: "username.servername". */
export function rememberedWall(typed: string): WallTitle[] | undefined {
	const name = typed.trim().toLowerCase();
	if (!name) return undefined;
	const kept = walls();
	const found = [name, name.replace(/\.[^.]*$/, '')].find((key) => Object.hasOwn(kept, key));
	return found && Array.isArray(kept[found]) && kept[found].length ? kept[found] : undefined;
}

export type WallPicture = { url: string; tall: boolean };

/** Banners and posters in turns, in every row and from one row to the next. A short list comes again. */
export function wallRows(titles: readonly WallTitle[], rows: number, length: number): WallPicture[][] {
	const banners = titles.flatMap(({ banner }) => banner ?? []);
	const posters = titles.flatMap(({ poster }) => poster ?? []);
	if (!banners.length && !posters.length) return [];
	return Array.from({ length: rows }, (_, row) =>
		Array.from({ length }, (_, at) => {
			const tall = banners.length === 0 || (posters.length > 0 && (row + at) % 2 === 1);
			const from = tall ? posters : banners;
			// From the other end of the list, so a banner and its poster aren't beside each other.
			const place = row * length + at + (tall ? Math.floor(from.length / 2) : 0);
			return { url: from[Math.floor(place / 2) % from.length]!, tall };
		})
	);
}
