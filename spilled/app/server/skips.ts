/**
 * Where the recap, the opening titles and the credits are, from three open databases that
 * viewers fill in: TheIntroDB, IntroDB and SkipDB. None needs a key.
 */
export type Segment = { start: number; end: number | null; type: 'intro' | 'recap' | 'credits' | 'outro' };
type Found = Segment & { weight: number };
export type Asked = {
	tmdbId: number;
	imdbId?: string | undefined;
	episode?: { season: number; number: number } | undefined;
};

const TIMEOUT = 6000;
/** Two that are closer than this are the same one. */
const NEAR = 15;

type Raw = Record<string, unknown>;
const object = (value: unknown): Raw => (value && typeof value === 'object' ? (value as Raw) : {});
const seconds = (value: unknown) => (typeof value === 'number' ? value / 1000 : undefined);

function segment(type: Segment['type'], value: unknown, usual: number): Found[] {
	const { start_ms, end_ms, confidence } = object(value);
	const start = seconds(start_ms) ?? 0;
	const end = seconds(end_ms) ?? null;
	if (start_ms === undefined && end === null) return [];
	if (end !== null && end <= start) return [];
	return [{ type, start, end, weight: Math.max(0.1, typeof confidence === 'number' ? confidence : usual) }];
}

/** What sources agree on becomes one, with a little room so a skip never lands in the titles. */
export function merge(found: readonly Found[]): Segment[] {
	const result: Segment[] = [];
	for (const type of ['recap', 'intro', 'credits', 'outro'] as const) {
		const groups: Found[][] = [];
		for (const one of found.filter((f) => f.type === type).sort((a, b) => a.start - b.start)) {
			const last = groups.at(-1);
			if (last && Math.abs(one.start - last[0]!.start) <= NEAR) last.push(one);
			else groups.push([one]);
		}
		for (const group of groups) {
			const weight = group.reduce((sum, one) => sum + one.weight, 0);
			const mean = (of: (one: Found) => number) => group.reduce((sum, one) => sum + of(one) * one.weight, 0) / weight;
			const open = group.some((one) => one.end === null);
			result.push({ type, start: mean((one) => one.start), end: open ? null : mean((one) => one.end!) });
		}
	}
	return result.sort((a, b) => a.start - b.start);
}

/** `complete` is false when a database didn't answer, so it is worth asking again soon. */
export async function findSkips(
	{ tmdbId, imdbId, episode }: Asked,
	fetcher: typeof globalThis.fetch = globalThis.fetch
): Promise<{ segments: Segment[]; complete: boolean }> {
	let complete = true;
	const ask = async (address: string, query: Record<string, string>): Promise<Raw> => {
		const params = new URLSearchParams({
			...query,
			...(episode ? { season: `${episode.season}`, episode: `${episode.number}` } : {})
		});
		try {
			const response = await fetcher(`${address}?${params}`, {
				headers: { accept: 'application/json' },
				signal: AbortSignal.timeout(TIMEOUT)
			});
			if (response.ok) return object(await response.json());
			if (response.status !== 404 && response.status !== 400) complete = false;
		} catch {
			complete = false;
		}
		return {};
	};
	const [first, second, third] = await Promise.all([
		ask('https://api.theintrodb.org/v3/media', { tmdb_id: `${tmdbId}`, ...(imdbId ? { imdb_id: imdbId } : {}) }),
		imdbId ? ask('https://api.introdb.app/segments', { imdb_id: imdbId }) : {},
		imdbId && episode ? ask('https://api.skipdb.tv/api/segments', { imdb_id: imdbId }) : {}
	]);
	const every = (value: unknown) => (Array.isArray(value) ? value : []);
	const segments = object((third as Raw).segments);
	return {
		complete,
		segments: merge([
			...(['intro', 'recap', 'credits'] as const).flatMap((type) =>
				every((first as Raw)[type]).flatMap((value) => segment(type, value, 1))
			),
			...(['intro', 'recap', 'outro'] as const).flatMap((name) => {
				// The same thing by another name.
				const type = name === 'outro' ? 'credits' : name;
				return [...segment(type, (second as Raw)[name], 0.7), ...segment(type, segments[name], 0.5)];
			})
		])
	};
}
