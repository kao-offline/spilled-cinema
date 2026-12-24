import { actions, ApiError, reads, type DownloadJob, type TitleRef } from './api/index.ts';
import { tabCache } from './api/index.ts';
import { notices } from './app.svelte.ts';

const POLL = 1500;
export const isActive = (job: DownloadJob) => job.state === 'running' || job.state === 'queued';

/** Follows the server's downloads for as long as something is running. */
export function followDownloads(): () => void {
	const query = reads().downloads();
	let timer: ReturnType<typeof setTimeout>;
	let stopped = false;
	const next = async () => {
		await query.ready;
		if (stopped) return;
		if (query.data?.jobs.some(isActive) && !document.hidden) await tabCache().refresh(query);
		timer = setTimeout(next, POLL);
	};
	void next();
	return () => {
		stopped = true;
		clearTimeout(timer);
	};
}

/** Has the server fetch it. A server that only has its own files gives us the file instead. */
export async function download(ref: TitleRef, code: string, title: string): Promise<void> {
	try {
		await actions.startDownload(ref, code);
		notices.show('Downloading on the server.');
		reads().downloads();
	} catch (cause) {
		if (!(cause instanceof ApiError && cause.notAvailable)) return failed(cause);
		await saveHere(ref, code, title).catch(failed);
	}
}

const failed = (cause: unknown) =>
	notices.show((cause instanceof Error && cause.message) || 'The download did not start.');

async function saveHere(ref: TitleRef, code: string, title: string): Promise<void> {
	const { kind, stream, subtitles } = await actions.play(ref, code, {});
	const fileId = kind === 'file' ? stream.match(/^\/media\/([^/?]+)$/)?.[1] : undefined;
	if (!fileId) throw new Error("This can't be downloaded.");
	// Only for someone who saves one.
	const { deviceFiles } = await import('./offline/files.svelte.ts');
	await deviceFiles.open();
	await deviceFiles.save({ fileId: decodeURIComponent(fileId), title, captions: subtitles.length > 0 });
	notices.show('Saving to this device.');
}

export async function removeDownload(id: string): Promise<void> {
	try {
		await actions.removeDownload(id);
	} catch (cause) {
		if (cause instanceof ApiError) notices.show(cause.message);
	}
	reads().downloads();
}
