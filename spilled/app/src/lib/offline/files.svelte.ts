import * as disk from '../api/persist.ts';
import { folder } from './folder.ts';
import type { SaveMessage, SaveRequest } from './worker.ts';

export type DeviceFile = {
	/** Also the file's name on disk. */
	name: string;
	/** The server's file, for finishing a download that was cut off. */
	fileId?: string;
	title: string;
	received: number;
	/** 0 while unknown. */
	total: number;
	state: 'saving' | 'waiting' | 'failed' | 'done';
	error?: string;
	/** The `ETag` or date that tells whether the server still has the file we have part of. */
	etag?: string;
	/** Subtitles as WebVTT, kept next to the video. */
	captions?: string;
	at: number;
};

export type SaveJob = { fileId: string; title: string; captions?: boolean };

const RETRY_DELAY = 5000;

/** Videos kept in this browser. They play without a connection. */
export class DeviceFiles {
	list = $state.raw<DeviceFile[]>([]);
	loaded = $state(false);
	#workers = new Map<string, Worker>();

	static get supported(): boolean {
		return (
			typeof navigator !== 'undefined' &&
			typeof navigator.storage?.getDirectory === 'function' &&
			typeof Worker !== 'undefined'
		);
	}

	/** Reads what is here and carries on with what was cut off. */
	async open(): Promise<void> {
		if (this.loaded || !DeviceFiles.supported) return;
		const known = await disk.values<DeviceFile>('files');
		const onDisk = new Map<string, number>();
		try {
			const entries = (
				(await folder()) as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }
			).entries();
			for await (const [name, handle] of entries) {
				if (handle.kind !== 'file') continue;
				onDisk.set(name, (await (handle as FileSystemFileHandle).getFile()).size);
			}
		} catch {
			return;
		}
		const list = known.filter((file) => onDisk.has(file.name) || file.state !== 'done');
		for (const [name, size] of onDisk) {
			if (list.some((file) => file.name === name)) continue;
			// Saved by the Rune app, which kept no notes.
			list.push({
				name,
				title: name.replace(/\.(mp4|mkv)$/i, ''),
				received: size,
				total: size,
				state: 'done',
				at: 0
			});
		}
		this.list = list
			.map((file) => (file.state === 'saving' ? { ...file, state: 'waiting' as const } : file))
			.sort((a, b) => b.at - a.at);
		this.loaded = true;
		this.resume();
	}

	find(fileId: string): DeviceFile | undefined {
		return this.list.find((file) => file.fileId === fileId);
	}

	async save({ fileId, title, captions }: SaveJob): Promise<void> {
		if (!DeviceFiles.supported) throw new Error("This browser can't keep videos offline.");
		const have = this.find(fileId);
		if (have?.state === 'done' || have?.state === 'saving') return;
		// Asks the browser not to clear these files when space gets low.
		void navigator.storage.persist?.().catch(() => false);
		const file: DeviceFile = have
			? { ...have, state: 'saving', error: undefined }
			: { name: `${fileId}.mp4`, fileId, title, received: 0, total: 0, state: 'saving', at: Date.now() };
		this.#put(file);
		if (captions && !file.captions) void this.#saveCaptions(fileId, file.name);
		this.#start(file);
	}

	/** Goes on with downloads that wait for the connection or a visible tab. */
	resume(): void {
		for (const file of this.list) if (file.state === 'waiting') this.#start(file);
	}

	async remove(name: string): Promise<void> {
		this.#workers.get(name)?.terminate();
		this.#workers.delete(name);
		this.list = this.list.filter((file) => file.name !== name);
		await disk.remove('files', name);
		try {
			await (await folder()).removeEntry(name);
		} catch {
			// Never got as far as a file, or the browser cleared it.
		}
	}

	/** An address the player can open. Give it back with `URL.revokeObjectURL`. */
	async url(name: string): Promise<{ video: string; captions?: string }> {
		try {
			const handle = await (await folder()).getFileHandle(name);
			const video = URL.createObjectURL(await handle.getFile());
			const text = this.list.find((file) => file.name === name)?.captions;
			const captions = text && URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
			return { video, captions: captions || undefined };
		} catch {
			throw new Error('That video is no longer on this device.');
		}
	}

	#put(file: DeviceFile, store = true): void {
		const known = this.list.some((f) => f.name === file.name);
		this.list = known
			? this.list.map((f) => (f.name === file.name ? file : f))
			: [file, ...this.list];
		if (store) void disk.write('files', file.name, file);
	}

	#change(name: string, change: Partial<DeviceFile>, store = true): void {
		const file = this.list.find((f) => f.name === name);
		if (file) this.#put({ ...file, ...change }, store);
	}

	#start(file: DeviceFile): void {
		const { name, fileId, etag } = file;
		if (!fileId || this.#workers.has(name)) return;
		const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
		this.#workers.set(name, worker);
		const end = (change: Partial<DeviceFile>) => {
			worker.terminate();
			if (this.#workers.get(name) === worker) this.#workers.delete(name);
			this.#change(name, change);
		};
		worker.onmessage = ({ data }: MessageEvent<SaveMessage>) => {
			switch (data.type) {
				case 'progress': {
					const { received, total } = data;
					const tag = data.etag ? { etag: data.etag } : {};
					this.#change(name, { state: 'saving', received, total, ...tag }, Boolean(data.etag));
					break;
				}
				case 'done':
					end({ state: 'done', received: data.size, total: data.size, error: undefined });
					break;
				case 'failed':
					end({ state: data.retry ? 'waiting' : 'failed', error: data.message });
					if (data.retry) setTimeout(() => navigator.onLine && this.resume(), RETRY_DELAY);
			}
		};
		worker.onerror = () => end({ state: 'failed', error: "This browser can't keep videos offline." });
		worker.postMessage({ name, etag, url: `/media/${encodeURIComponent(fileId)}` } satisfies SaveRequest);
		this.#change(name, { state: 'saving', error: undefined }, false);
	}

	async #saveCaptions(fileId: string, name: string): Promise<void> {
		try {
			const response = await fetch(`/media/${encodeURIComponent(fileId)}/captions`);
			if (response.ok) this.#change(name, { captions: await response.text() });
		} catch {
			// The video is what matters.
		}
	}
}

export const deviceFiles = new DeviceFiles();
