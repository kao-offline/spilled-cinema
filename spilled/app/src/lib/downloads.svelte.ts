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

export async function download(ref: TitleRef, code: string, lang?: string | null): Promise<void> {
	try {
		await actions.startDownload(ref, code, lang);
		notices.show('Downloading on the server.');
		reads().downloads();
	} catch (cause) {
		notices.show(cause instanceof ApiError ? cause.message : 'The download did not start.');
	}
}

export async function removeDownload(id: string): Promise<void> {
	try {
		await actions.removeDownload(id);
	} catch (cause) {
		if (cause instanceof ApiError) notices.show(cause.message);
	}
	reads().downloads();
}
