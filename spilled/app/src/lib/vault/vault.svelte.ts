import {
	canPlay,
	episodeLabel,
	flatEpisodes,
	libraryItem,
	nextEpisode,
	progressKey,
	watched
} from '../api/format.ts';
import { ApiError, request, type Fetch } from '../api/request.ts';
import type { LibraryItem, ProfileState, Progress, Title } from '../api/types.ts';
import { everything, type Find } from '../watchable.ts';
import { applyOp, listPatch, mergeProgress, samePage, sameTitle, type ItemRef, type ListOp, type ProgressMap } from './ops.ts';

/** Where the vault keeps things between visits. */
export interface VaultDisk {
	read<T>(key: string): Promise<T | undefined>;
	write(key: string, value: unknown): Promise<unknown>;
	remove(key: string): Promise<unknown>;
}

/** `localStorage`, or anything like it. */
export type KeyValue = Pick<Storage, 'getItem' | 'setItem'>;

export type VaultOptions = {
	fetch?: Fetch;
	disk?: VaultDisk;
	guest?: KeyValue;
	/** Told when a change had to be undone. */
	onrollback?: (error: ApiError) => void;
	now?: () => number;
	/** Waits between tries, in milliseconds. */
	retryDelays?: number[];
	/** What can be played comes later, with `watchable`. Without this, everything can. */
	waits?: boolean;
};

/** Names the Rune app used, so what a guest collected there is still here. */
const GUEST_LIST = 'spilled-library.guest.v2';
const GUEST_PROGRESS = 'spilled-progress.guest.v2';
const RETRY_DELAYS = [1000, 3000, 10_000, 30_000];
const MAX_BATCH = 500;

type Pending = { ops: ListOp[]; progress: ProgressMap };
/** What the server sends with Home, before the whole vault is here. */
export type VaultSeed = {
	upNext: Progress[];
	list: LibraryItem[];
	/** Of the title at the top, so its button already says "Resume". */
	progress?: ProgressMap;
};
const NOTHING: VaultSeed = { upNext: [], list: [] };

/** The title at the top of Home: the newest one with a picture. */
export const topTitle = (list: readonly LibraryItem[]) => list.find((item) => item.provider && item.backdrop);

/**
 * Saved titles and watch positions of the chosen profile.
 *
 * The screen shows the server's copy with this device's unsent changes on top. A
 * change shows at once; if the server refuses it, it is taken off again and the
 * server's copy shows through. If the server can't be reached the change waits,
 * also across a restart.
 */
export class Vault {
	#fetch: Fetch;
	#disk: VaultDisk | undefined;
	#guest: KeyValue | undefined;
	#onrollback: ((error: ApiError) => void) | undefined;
	#now: () => number;
	#delays: number[];

	#profile: string | null = null;
	#baseList = $state.raw<LibraryItem[]>([]);
	#baseProgress = $state.raw<ProgressMap>({});
	#ops = $state.raw<ListOp[]>([]);
	#unsent = $state.raw<ProgressMap>({});
	#seed = $state.raw<VaultSeed>(NOTHING);
	/** True once there is a real copy to show, from this device or the server. */
	loaded = $state(false);
	#find = $state.raw<Find>();
	/** The whole vault is here, and which titles in it can be played. */
	readonly settled = $derived(this.loaded && this.#find !== undefined);
	/** What Home shows is known, even when that is nothing. */
	readonly known = $derived(this.settled || this.#seed !== NOTHING);
	/** The last try to get the server's copy didn't work. */
	failed = $state(false);

	#sending: Promise<void> | undefined;
	#sendingProgress: Promise<void> | undefined;
	#attempts = { list: 0, progress: 0 };
	#listPatchUnsupported = false;
	#timer: ReturnType<typeof setTimeout> | undefined;
	/** Unsent changes from the last visit are still being read; nothing may be sent yet. */
	#restoring = false;
	/** Counts list saves, to spot a server copy that was read before one. */
	#saves = 0;

	readonly list = $derived(
		this.#ops.reduce(applyOp, this.loaded ? this.#baseList : this.#seed.list)
	);
	readonly progress = $derived(
		mergeProgress(this.loaded ? this.#baseProgress : (this.#seed.progress ?? {}), this.#unsent)
	);
	readonly favorites = $derived(this.list.filter((i) => i.favorite));
	/** Saved titles that can be played here. The server already chose what it sent with Home. */
	readonly playable = $derived(this.settled ? this.list.flatMap((item) => this.#find!(item) ?? []) : this.#seed.list);
	/** The others: saved from a source this server doesn't have, or a file that is gone. */
	readonly missing = $derived(this.settled ? this.list.filter((item) => !this.#find!(item)) : []);
	readonly upNext = $derived(
		this.settled ? upNext(this.progress, this.list, this.#find) : this.#seed.upNext
	);

	constructor(options: VaultOptions = {}) {
		this.#fetch = options.fetch ?? ((...args) => globalThis.fetch(...args));
		this.#disk = options.disk;
		this.#guest = options.guest;
		this.#onrollback = options.onrollback;
		this.#now = options.now ?? Date.now;
		this.#delays = options.retryDelays ?? RETRY_DELAYS;
		if (!options.waits) this.#find = everything;
	}

	/** Which titles can be played here. Known once the server said so, and again when that changes. */
	watchable(find: Find): void {
		this.#find = find;
	}
	/** Undefined while it isn't known. */
	canWatch(title: ItemRef): boolean | undefined {
		return this.#find && this.#find(title) !== undefined;
	}
	/** Where a title from a source that is gone can be played now. */
	elsewhere(title: ItemRef): ItemRef | undefined {
		const found = this.#find?.(title);
		return found === title ? undefined : found;
	}

	get profile(): string | null {
		return this.#profile;
	}

	/** Changes the server doesn't have yet. */
	get waiting(): number {
		return this.#ops.length + Object.keys(this.#unsent).length;
	}

	seed(seed: VaultSeed | null | undefined): void {
		if (seed && !this.loaded) this.#seed = seed;
	}

	// ------------------------------------------------------------ opening

	/** Someone who isn't signed in: everything stays in this browser. */
	openGuest(): void {
		this.#reset(null);
		this.#baseList = this.#guestRead<LibraryItem[]>(GUEST_LIST, []);
		this.#baseProgress = this.#guestRead<ProgressMap>(GUEST_PROGRESS, {});
		this.loaded = true;
	}

	/** Shows this device's copy, then the server's. Guest finds move into the profile. */
	async open(profile: string): Promise<void> {
		if (this.#profile === profile && this.loaded) return this.refresh();
		this.#reset(profile);
		this.#restoring = true;
		const [saved, pending] = await Promise.all([
			this.#disk?.read<ProfileState>(`vault:${profile}`),
			this.#disk?.read<Pending>(`vault-pending:${profile}`)
		]);
		if (this.#profile !== profile) return;
		this.#restoring = false;
		if (pending) {
			// Changes made while the disk was being read come after the stored ones.
			this.#ops = [...pending.ops, ...this.#ops];
			this.#unsent = mergeProgress(pending.progress, this.#unsent);
		}
		if (saved && !this.loaded) {
			this.#baseList = saved.list;
			this.#baseProgress = saved.progress;
			this.loaded = true;
		}
		await this.refresh();
		if (this.#profile === profile) this.#adoptGuest();
	}

	/** Gets the server's copy again and sends what is waiting. */
	async refresh(): Promise<void> {
		const profile = this.#profile;
		if (!profile) return;
		try {
			await this.#sending;
			const saves = this.#saves;
			const state = await this.#state(profile);
			if (this.#profile !== profile) return;
			if (saves === this.#saves) this.#accept(state);
			this.failed = false;
		} catch {
			this.failed = this.#profile === profile;
			// Offline or signed out: this device's copy stays on screen.
		}
		this.#kick();
	}

	#reset(profile: string | null): void {
		clearTimeout(this.#timer);
		this.#profile = profile;
		this.#baseList = [];
		this.#baseProgress = {};
		this.#ops = [];
		this.#unsent = {};
		this.#attempts = { list: 0, progress: 0 };
		this.#restoring = false;
		this.loaded = false;
		this.failed = false;
	}

	/** Signing out: nothing of this profile stays on the device. */
	async forget(): Promise<void> {
		const profile = this.#profile;
		this.#reset(null);
		this.#seed = NOTHING;
		if (!profile) return;
		await this.#disk?.remove(`vault:${profile}`);
		await this.#disk?.remove(`vault-pending:${profile}`);
	}

	#accept(state: ProfileState): void {
		this.#baseList = state.list;
		// Positions are only ever added, so one we know and the server's copy lacks is newer.
		this.#baseProgress = mergeProgress(state.progress, this.#baseProgress);
		this.loaded = true;
		this.#save();
	}

	#save(): void {
		if (!this.#profile) return;
		void this.#disk?.write(`vault:${this.#profile}`, {
			list: this.#baseList,
			progress: this.#baseProgress
		} satisfies ProfileState);
	}

	#savePending(): void {
		if (!this.#profile) return;
		void this.#disk?.write(`vault-pending:${this.#profile}`, {
			ops: this.#ops,
			progress: this.#unsent
		} satisfies Pending);
	}

	#guestRead<T>(key: string, empty: T): T {
		try {
			return (JSON.parse(this.#guest?.getItem(key) ?? 'null') as T | null) ?? empty;
		} catch {
			return empty;
		}
	}

	#guestWrite(key: string, value: unknown): void {
		try {
			this.#guest?.setItem(key, JSON.stringify(value));
		} catch {
			// Full or blocked storage: it still works until the tab closes.
		}
	}

	#adoptGuest(): void {
		const list = this.#guestRead<LibraryItem[]>(GUEST_LIST, []);
		const progress = this.#guestRead<ProgressMap>(GUEST_PROGRESS, {});
		if (!list.length && !Object.keys(progress).length) return;
		// Oldest first, because each one is added at the top.
		for (const item of [...list].reverse()) {
			this.#change({ type: 'add', item });
			if (item.favorite) this.#change({ type: 'favorite', item, value: true });
		}
		if (Object.keys(progress).length) {
			this.#unsent = mergeProgress(this.#unsent, progress);
			this.#savePending();
			void this.flush();
		}
		this.#guestWrite(GUEST_LIST, []);
		this.#guestWrite(GUEST_PROGRESS, {});
	}

	// --------------------------------------------------------- saved titles

	find(ref: ItemRef): LibraryItem | undefined {
		return this.list.find((i) => samePage(i, ref)) ?? this.list.find((i) => sameTitle(i, ref));
	}

	add(title: Title): void {
		this.#change({ type: 'add', item: libraryItem(title, this.#now()) });
	}

	addItem(item: LibraryItem): void {
		this.#change({ type: 'add', item });
	}

	remove(ref: ItemRef): void {
		const { provider, kind, slug, tmdbId } = ref;
		this.#change({ type: 'remove', ref: { provider, kind, slug, tmdbId } });
	}

	toggleFavorite(title: Title | LibraryItem): void {
		const item = 'at' in title ? title : libraryItem(title, this.#now());
		this.#change({ type: 'favorite', item, value: !this.find(item)?.favorite });
	}

	/** A title was just loaded: its entry picks up new episodes and missing artwork. */
	enrich(title: Title): void {
		this.#change({ type: 'enrich', item: libraryItem(title, this.#now()) });
	}

	/** Someone chose other pictures for a title. */
	redress(title: Title): void {
		this.#change({ type: 'redress', item: libraryItem(title, this.#now()) });
	}

	#change(op: ListOp): void {
		// Nothing to do, unless the real list hasn't arrived yet.
		if (this.loaded && applyOp(this.list, op) === this.list) return;
		if (!this.#profile) {
			this.#baseList = applyOp(this.#baseList, op);
			this.#guestWrite(GUEST_LIST, this.#baseList);
			return;
		}
		this.#ops = [...this.#ops, op];
		this.#savePending();
		this.#kick();
	}

	/** Sends waiting changes, one request at a time. */
	#kick(): void {
		if (!this.#profile || this.#restoring || this.#sending) return;
		if (!this.#ops.length) {
			if (Object.keys(this.#unsent).length) void this.flush();
			return;
		}
		clearTimeout(this.#timer);
		const task = this.#send(this.#profile).finally(() => {
			if (this.#sending === task) this.#sending = undefined;
		});
		this.#sending = task;
		void task.then(() => {
			if (this.#ops.length && this.#attempts.list === 0) this.#kick();
		});
	}

	async #send(profile: string): Promise<void> {
		// Changes made in the same moment go together.
		await Promise.resolve();
		const batch = this.#ops;
		try {
			// What changes depends on what is there, so the server's copy comes first.
			if (!this.loaded) this.#accept(await this.#state(profile));
			if (this.#profile !== profile) return;
			let nextList = batch.reduce(applyOp, this.#baseList);
			// Prefer a patch; a full-list legacy server must be re-read before replacement.
			const patch = listPatch(this.#baseList, nextList);
			if (patch.set.length || patch.remove.length) {
				if (!this.#listPatchUnsupported) {
					try {
						await request(this.#fetch, `/api/profiles/${profile}/list`, {
							method: 'PATCH',
							body: patch
						});
					} catch (cause) {
						if (!(cause instanceof ApiError) || cause.status !== 405) throw cause;
						this.#listPatchUnsupported = true;
					}
				}
				if (this.#listPatchUnsupported) {
					const latest = await this.#state(profile);
					if (this.#profile !== profile) return;
					nextList = batch.reduce(applyOp, latest.list);
					if (nextList !== latest.list) {
						await request(this.#fetch, `/api/profiles/${profile}/list`, {
							method: 'PUT',
							body: nextList
						});
					}
				}
			}
			if (this.#profile !== profile) return;
			this.#ops = this.#ops.slice(batch.length);
			this.#attempts.list = 0;
			this.#saves++;
			this.#baseList = nextList;
			this.#save();
			this.#savePending();
		} catch (cause) {
			if (this.#profile !== profile) return;
			const error = cause instanceof ApiError ? cause : new ApiError(0, {});
			if (this.#retryLater(error, 'list')) return;
			this.#ops = this.#ops.slice(batch.length);
			this.#attempts.list = 0;
			this.#savePending();
			this.#onrollback?.(error);
		}
	}

	/**
	 * Plans another try. No connection waits for as long as it takes; a server that
	 * keeps failing gets a few tries and then counts as a refusal.
	 */
	#retryLater(error: ApiError, what: 'list' | 'progress'): boolean {
		if (!error.retryable) return false;
		const attempt = this.#attempts[what];
		if (error.status !== 0 && attempt >= this.#delays.length) return false;
		this.#attempts[what]++;
		clearTimeout(this.#timer);
		this.#timer = setTimeout(
			() => this.#sendAll(),
			this.#delays[Math.min(attempt, this.#delays.length - 1)] ?? 0
		);
		return true;
	}

	#sendAll(): void {
		this.#kick();
		void this.flush();
	}

	/** The connection is back: don't wait for the next planned try. */
	retryNow(): void {
		this.#attempts = { list: 0, progress: 0 };
		this.#sendAll();
	}

	#state(profile: string): Promise<ProfileState> {
		return request<ProfileState>(this.#fetch, `/api/profiles/${profile}/state`);
	}

	// ------------------------------------------------------------ progress

	progressFor(title: ItemRef, code: string): Progress | undefined {
		return (
			this.progress[progressKey(title.provider ?? '', title.kind, title.slug ?? '', code)] ??
			(title.tmdbId ? this.progress[`tmdb:${title.kind}:${title.tmdbId}/${code}`] : undefined)
		);
	}

	/** Notes a position. It is sent with the next `flush`. */
	record(key: string, entry: Progress): void {
		if (!this.#profile) {
			this.#baseProgress = mergeProgress(this.#baseProgress, { [key]: entry });
			this.#guestWrite(GUEST_PROGRESS, this.#baseProgress);
			return;
		}
		this.#unsent = mergeProgress(this.#unsent, { [key]: entry });
	}

	setWatched(title: Title, code: string, value: boolean): void {
		const at = flatEpisodes(title).find((e) => e.episode.code === code);
		const length = value ? 1 : 0;
		this.record(progressKey(title.provider, title.kind, title.slug, code), {
			provider: title.provider,
			kind: title.kind,
			slug: title.slug,
			tmdbId: title.meta?.tmdbId,
			code,
			title: title.title,
			poster: title.meta?.backdrop ?? title.meta?.poster ?? title.poster,
			label: at && episodeLabel(at),
			episode: at?.episode.title,
			t: length,
			d: length,
			at: this.#now()
		});
		void this.flush();
	}

	/** Sends unsent positions. `leaving` lets the request outlive the page. */
	flush({ leaving = false } = {}): Promise<void> {
		if (leaving) return this.#sendProgress(true);
		this.#sendingProgress ??= this.#sendProgress(false).finally(
			() => (this.#sendingProgress = undefined)
		);
		return this.#sendingProgress;
	}

	async #sendProgress(keepalive: boolean): Promise<void> {
		const profile = this.#profile;
		const batch = Object.fromEntries(Object.entries(this.#unsent).slice(0, MAX_BATCH));
		if (!profile || this.#restoring || !Object.keys(batch).length) return;
		this.#savePending();
		try {
			await request(this.#fetch, `/api/profiles/${profile}/progress`, {
				method: 'POST',
				body: batch,
				keepalive
			});
			if (this.#profile !== profile) return;
			this.#baseProgress = mergeProgress(this.#baseProgress, batch);
			this.#attempts.progress = 0;
			this.#settleProgress(batch);
			this.#save();
			if (Object.keys(this.#unsent).length) await this.#sendProgress(false);
		} catch (cause) {
			if (this.#profile !== profile) return;
			const error = cause instanceof ApiError ? cause : new ApiError(0, {});
			if (this.#retryLater(error, 'progress')) return;
			this.#attempts.progress = 0;
			this.#settleProgress(batch);
			this.#onrollback?.(error);
		}
	}

	/** Takes a finished batch off, except positions that moved on in the meantime. */
	#settleProgress(batch: ProgressMap): void {
		this.#unsent = Object.fromEntries(
			Object.entries(this.#unsent).filter(([key, entry]) => batch[key]?.at !== entry.at)
		);
		this.#savePending();
	}
}

const MAX_UP_NEXT = 16;

/**
 * "Up next": per title the episode in progress, or the one after the last finished
 * episode when the vault knows the title's episodes.
 */
export function upNext(progress: ProgressMap, list: LibraryItem[], find: Find = everything): Progress[] {
	const latest = new Map<string, Progress>();
	for (const seen of Object.values(progress)) {
		const p = find(seen);
		// Another source may count the episodes in its own way.
		if (!p || (p !== seen && p.kind !== 'movie')) continue;
		const id =
			p.provider && p.slug
				? `${p.provider}:${p.kind}:${p.slug}`
				: p.tmdbId
					? `tmdb:${p.kind}:${p.tmdbId}`
					: undefined;
		if (!id) continue;
		const best = latest.get(id);
		if (!best || p.at > best.at) latest.set(id, p);
	}
	const result: Progress[] = [];
	for (const p of latest.values()) {
		if (!watched(p)) {
			if (p.t > 5) result.push(p);
			continue;
		}
		const next = nextEpisode(
			list.find((i) => samePage(i, p)),
			p.code
		);
		if (!next) continue;
		result.push({
			...p,
			code: next.episode.code,
			label: episodeLabel(next),
			episode: next.episode.title,
			t: 0,
			d: 0
		});
	}
	return result.sort((a, b) => b.at - a.at).slice(0, MAX_UP_NEXT);
}

export type NextUp = { code: string; label?: string; resume: boolean };

/** What the play button of a title does. */
export function nextUp(
	title: Title,
	progressFor: (code: string) => Progress | undefined
): NextUp | undefined {
	if (!canPlay(title)) return undefined;
	if (title.kind === 'movie') {
		const p = progressFor('movie');
		return { code: 'movie', resume: Boolean(p && !watched(p) && p.t > 20) };
	}
	const all = flatEpisodes(title);
	let last = -1;
	let latest: Progress | undefined;
	all.forEach(({ episode }, i) => {
		const p = progressFor(episode.code);
		if (p && (!latest || p.at > latest.at)) {
			latest = p;
			last = i;
		}
	});
	const from = (i: number, resume: boolean): NextUp | undefined => {
		const entry = all.slice(i).find(({ episode }) => canPlay(episode));
		return entry && { code: entry.episode.code, label: episodeLabel(entry), resume };
	};
	if (latest && !watched(latest)) {
		const here = canPlay(all[last]?.episode);
		return from(last, here && latest.t > 0) ?? from(0, false);
	}
	return from(last + 1, false) ?? from(0, false);
}
