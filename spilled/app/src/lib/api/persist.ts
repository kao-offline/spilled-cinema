/**
 * A small key/value store on IndexedDB, so a repeat visit has something to show
 * before the network answers. Every call is allowed to fail quietly: private
 * windows and full disks only cost the head start.
 */

const NAME = 'spilled';
const VERSION = 1;
export type StoreName = 'responses' | 'state' | 'files';

let opening: Promise<IDBDatabase | null> | undefined;

function open(): Promise<IDBDatabase | null> {
	if (typeof indexedDB === 'undefined') return Promise.resolve(null);
	opening ??= new Promise((resolve) => {
		const request = indexedDB.open(NAME, VERSION);
		request.onupgradeneeded = () => {
			for (const store of ['responses', 'state', 'files'] satisfies StoreName[]) {
				if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store);
			}
		};
		request.onsuccess = () => {
			const db = request.result;
			// Safari drops the connection in the background; open a new one next time.
			db.onclose = () => (opening = undefined);
			db.onversionchange = () => {
				db.close();
				opening = undefined;
			};
			resolve(db);
		};
		request.onerror = () => resolve(null);
		request.onblocked = () => resolve(null);
	});
	return opening;
}

async function run<T>(
	store: StoreName,
	mode: IDBTransactionMode,
	action: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | undefined> {
	const db = await open();
	if (!db) return undefined;
	try {
		return await new Promise<T | undefined>((resolve) => {
			const transaction = db.transaction(store, mode);
			const request = action(transaction.objectStore(store));
			let value: T | undefined;
			request.onsuccess = () => {
				value = request.result;
				if (mode === 'readonly') resolve(value);
			};
			transaction.oncomplete = () => resolve(value);
			transaction.onerror = () => resolve(undefined);
			transaction.onabort = () => resolve(undefined);
		});
	} catch {
		opening = undefined;
		return undefined;
	}
}

export const read = <T>(store: StoreName, key: string) =>
	run<T>(store, 'readonly', (s) => s.get(key) as IDBRequest<T>);
export const write = (store: StoreName, key: string, value: unknown) =>
	run(store, 'readwrite', (s) => s.put(value, key));
export const remove = (store: StoreName, key: string) =>
	run(store, 'readwrite', (s) => s.delete(key));
export const values = async <T>(store: StoreName) =>
	(await run<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>)) ?? [];
export const clear = (store: StoreName) => run(store, 'readwrite', (s) => s.clear());

/** Drops the oldest answers once there are more than `keep`. */
export async function trim(store: StoreName, keep: number): Promise<void> {
	const db = await open();
	if (!db) return;
	const keys = (await run<IDBValidKey[]>(store, 'readonly', (s) => s.getAllKeys())) ?? [];
	if (keys.length <= keep) return;
	const all = (await run<{ at: number }[]>(store, 'readonly', (s) => s.getAll())) ?? [];
	const byAge = keys
		.map((key, i) => ({ key, at: all[i]?.at ?? 0 }))
		.sort((a, b) => a.at - b.at)
		.slice(0, keys.length - keep);
	for (const { key } of byAge) await remove(store, String(key));
}
