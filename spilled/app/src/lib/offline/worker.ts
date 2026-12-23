/// <reference lib="webworker" />
import { folder } from './folder.ts';

/**
 * Writes a download to the private file system. Runs in a worker because Safari only
 * writes there from one. Picks up where an earlier try stopped.
 */

export type SaveRequest = { name: string; url: string; etag?: string };
export type SaveMessage =
	| { type: 'progress'; received: number; total: number; etag?: string }
	| { type: 'done'; size: number }
	| { type: 'failed'; message: string; retry: boolean };

/** Safari's types lag behind. */
type SyncHandle = {
	getSize(): number;
	write(data: Uint8Array, options: { at: number }): number;
	truncate(size: number): void;
	flush(): void;
	close(): void;
};

const REPORT_EVERY = 300;
const FLUSH_EVERY = 16 * 1024 * 1024;

const scope = self as unknown as DedicatedWorkerGlobalScope;
const tell = (message: SaveMessage) => scope.postMessage(message);

class SaveError extends Error {
	readonly retry: boolean;
	constructor(message: string, retry: boolean) {
		super(message);
		this.retry = retry;
	}
}

scope.onmessage = async ({ data }: MessageEvent<SaveRequest>) => {
	try {
		tell({ type: 'done', size: await save(data) });
	} catch (cause) {
		if (cause instanceof SaveError) {
			tell({ type: 'failed', message: cause.message, retry: cause.retry });
		} else if ((cause as DOMException)?.name === 'QuotaExceededError') {
			tell({ type: 'failed', message: 'There is not enough space on this device.', retry: false });
		} else {
			tell({ type: 'failed', message: 'The connection was lost.', retry: true });
		}
	}
};

async function save({ name, url, etag }: SaveRequest): Promise<number> {
	const file = await openFile(name);
	try {
		let at = etag ? file.getSize() : 0;
		const headers: Record<string, string> = at ? { range: `bytes=${at}-`, 'if-range': etag! } : {};
		const response = await fetch(url, { headers });
		// The file was complete already.
		if (response.status === 416) return at;
		if (!response.ok || !response.body) {
			const retry = response.status >= 500 || response.status === 429;
			throw new SaveError(`The server did not send the file (${response.status}).`, retry);
		}
		// Anything but "partial" is the whole file from the start.
		if (response.status !== 206) at = 0;
		file.truncate(at);
		const rest = Number(response.headers.get('content-length')) || 0;
		const total = rest ? at + rest : 0;
		const tag = response.headers.get('etag') ?? response.headers.get('last-modified') ?? undefined;
		await makeRoom(rest);
		tell({ type: 'progress', received: at, total, etag: tag });

		let reported = 0;
		let unflushed = 0;
		const reader = response.body.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			const written = file.write(value, { at });
			if (written < value.byteLength) throw new DOMException('', 'QuotaExceededError');
			at += written;
			unflushed += written;
			if (unflushed > FLUSH_EVERY) {
				file.flush();
				unflushed = 0;
			}
			const now = performance.now();
			if (now - reported > REPORT_EVERY) {
				reported = now;
				tell({ type: 'progress', received: at, total });
			}
		}
		if (total && at < total) throw new SaveError('The connection was lost.', true);
		return at;
	} finally {
		file.flush();
		file.close();
	}
}

async function openFile(name: string): Promise<SyncHandle> {
	try {
		const handle = await (await folder()).getFileHandle(name, { create: true });
		return await (
			handle as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }
		).createSyncAccessHandle();
	} catch {
		// Trying again won't help: the browser has storage but refuses to open it.
		throw new SaveError("This browser can't keep videos offline.", false);
	}
}

async function makeRoom(bytes: number): Promise<void> {
	const { quota, usage } = await navigator.storage.estimate();
	if (bytes && quota && usage !== undefined && quota - usage < bytes) {
		throw new DOMException('', 'QuotaExceededError');
	}
}
