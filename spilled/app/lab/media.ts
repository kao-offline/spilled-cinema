/** Empty until `npm run lab:media` has downloaded them. */
const files = import.meta.glob<string>('./media/{hero,poster}-*.jpg', {
	eager: true,
	query: '?url',
	import: 'default'
});
const clips = import.meta.glob<string>('./media/clip.mp4', { eager: true, query: '?url', import: 'default' });

export const clip = clips['./media/clip.mp4'];

/** Made-up titles. The pictures come from two open films. */
const TITLES = [
	...['Amber Sky', 'Meadow', 'The Keeper', 'Red Hour', 'Paper Wings', 'First Snow'],
	...['Below', 'Burrow', 'Nightfall', 'Salt Road', 'Mischief', 'Wyrmling']
];

/** The wide picture from the same film as each poster. */
const HEROES = [1, 2, 3, 1, 2, 4, 3, 2, 3, 4, 2, 1];

export interface Title {
	id: number;
	name: string;
	about: string;
	poster: string;
	hero: string;
}

export const titles: Title[] = TITLES.flatMap((name, n) => {
	const poster = files[`./media/poster-${n + 1}.jpg`];
	const hero = files[`./media/hero-${HEROES[n]}.jpg`];
	if (!poster || !hero) return [];
	const about = `${2010 + n} · ${88 + n * 4} min · Adventure`;
	return [{ id: n, name, about, poster, hero }];
});
