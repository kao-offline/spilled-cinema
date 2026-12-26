import { untrack } from 'svelte';
import { ApiError, request, type Fetch } from './request.ts';
import * as disk from './persist.ts';

/** One API answer on screen: what we have now, and whether a newer one is coming. */
export class Query<T> {
	readonly path: string;
	data = $state.raw<T>();
	error = $state.raw<ApiError>();
	#loading = false;
	#changes = $state(0);
	/** When `data` came from the server. 0 when it never did. */
	at = 0;
	/** How often a server that was still starting was asked again. */
	tries = 0;
	/** Settles, never rejects, once there is something to show: data or an error. */
	ready: Promise<void>;
	/** Settles when the copy on this device was looked up. */
	restored: Promise<void> | undefined;
	#settle!: () => void;

	constructor(path: string) {
		this.path = path;
		this.ready = new Promise((resolve) => (this.#settle = resolve));
	}

	/** Whether an answer is on its way. */
	get loading(): boolean {
		void this.#changes;
		return this.#loading;
	}
	set loading(value: boolean) {
		if (value === this.#loading) return;
		this.#loading = value;
		// Pages read the cache in derived values, which may start a refresh but not change
		// state: Svelte throws and the page stops. So whoever shows this hears of it just after.
		queueMicrotask(() => this.#changes++);
	}

	set(data: T, at: number): void {
		// The same answer again must not redraw the screen.
		if (this.data === undefined || JSON.stringify(this.data) !== JSON.stringify(data)) {
			this.data = data;
		}
		this.error = undefined;
		this.tries = 0;
		this.at = at;
		this.#settle();
	}

	fail(error: ApiError): void {
		this.error = error;
		this.#settle();
	}
}

export type QueryOptions = {
	/** An answer younger than this is used as it is, without asking again. */
	maxAge?: number;
	/** Keep the answer on this device for the next visit. */
	persist?: boolean;
	/** The `fetch` of a SvelteKit load, so server-rendered answers are reused. */
	fetch?: Fetch;
};

type Stored = { at: number; data: unknown };

/** A server that just started says 503 until it has read its films. */
const STARTING = { status: 503, tries: 10, wait: 2000 };
const KEEP_IN_MEMORY = 300;
const KEEP_ON_DISK = 200;

/**
 * Answers by path. In the browser there is one for the tab; on the server there is
 * one per request, so nobody ever sees somebody else's data.
 */
export class QueryCache {
	#fetch: Fetch;
	#disk: boolean;
	#entries = new Map<string, Query<unknown>>();
	#inflight = new Map<string, Promise<void>>();
	#generation = 0;
	/** Called for every "sign in first" answer. */
	onunauthorized: ((error: ApiError) => void) | undefined;

	constructor(fetch: Fetch, { disk = false } = {}) {
		this.#fetch = fetch;
		this.#disk = disk;
	}

	/** Returns at once: with the cached answer, or empty and loading. */
	get<T>(path: string, options: QueryOptions = {}): Query<T> {
		let query = this.#entries.get(path) as Query<T> | undefined;
		if (query) {
			// Most recently used last, so the oldest is dropped first.
			this.#entries.delete(path);
			this.#entries.set(path, query);
		} else {
			query = new Query<T>(path);
			this.#entries.set(path, query);
			if (this.#entries.size > KEEP_IN_MEMORY) {
				this.#entries.delete(this.#entries.keys().next().value!);
			}
			if (this.#disk && options.persist) query.restored = this.#restore(query);
		}
		// Untracked, or a derived value would ask again each time the answer changes.
		const empty = untrack(() => query.data === undefined);
		if (empty || Date.now() - query.at >= (options.maxAge ?? 0)) {
			void this.refresh(query, options);
		}
		return query;
	}

	/** What is cached for a path, without asking for it. */
	peek<T>(path: string): T | undefined {
		return this.#entries.get(path)?.data as T | undefined;
	}

	/** Asks the server again. Callers share one request per path. */
	refresh<T>(query: Query<T>, options: QueryOptions = {}): Promise<void> {
		const running = this.#inflight.get(query.path);
		if (running) return running;
		const generation = this.#generation;
		query.loading = true;
		// Runs before anyone hears of the answer, so whoever then asks again gets a new one.
		const done = () => {
			query.loading = false;
			if (this.#inflight.get(query.path) === task) this.#inflight.delete(query.path);
			return generation === this.#generation;
		};
		const task: Promise<void> = request<T>(options.fetch ?? this.#fetch, query.path).then(
			(data) => {
				if (!done()) return;
				query.set(data, Date.now());
				if (this.#disk && options.persist) {
					void disk.write('responses', query.path, { at: query.at, data } satisfies Stored);
				}
			},
			async (cause: unknown) => {
				// Without a connection this fails before the device's copy is read.
				await query.restored;
				if (!done()) return;
				const error = cause instanceof ApiError ? cause : new ApiError(0, {});
				query.fail(error);
				if (this.#disk && error.status === STARTING.status && query.tries++ < STARTING.tries) {
					setTimeout(() => {
						if (generation === this.#generation) void this.refresh(query, options);
					}, STARTING.wait);
				}
				if (error.status === 401 || error.setup) this.onunauthorized?.(error);
			}
		);
		this.#inflight.set(query.path, task);
		return task;
	}

	/** Forgets everything: another person is about to use this browser. */
	async clear(): Promise<void> {
		this.#generation++;
		this.#entries.clear();
		this.#inflight.clear();
		if (this.#disk) await disk.clear('responses');
	}

	/** Forgets answers whose path starts with `prefix`; the next read asks again. */
	drop(prefix: string): void {
		for (const [path, query] of this.#entries) if (path.startsWith(prefix)) query.at = 0;
	}

	tidy(): void {
		if (this.#disk) void disk.trim('responses', KEEP_ON_DISK);
	}

	async #restore<T>(query: Query<T>): Promise<void> {
		const generation = this.#generation;
		const stored = await disk.read<Stored>('responses', query.path);
		// The network can win this race; an old answer never replaces a new one.
		if (!stored || generation !== this.#generation || query.at >= stored.at) return;
		query.set(stored.data as T, stored.at);
	}
}
