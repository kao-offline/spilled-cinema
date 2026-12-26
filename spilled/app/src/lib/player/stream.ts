import type HlsType from 'hls.js';
import type { ErrorData, HlsConfig } from 'hls.js';
import { usesNativeHls } from './device.ts';

export type AudioTrack = { id: number; label: string; lang: string };

export type StreamEvents = {
	/** The stream is beyond repair. */
	failed(): void;
	audioTracks(tracks: AudioTrack[], current: number): void;
};

export type Stream = {
	chooseAudio(id: number): void;
	close(): void;
};

export type StreamOptions = { url: string; kind: 'hls' | 'file'; at: number };
/** Puts a stream on the video element, starting at `at` seconds. */
export type OpenStream = (
	video: HTMLVideoElement,
	options: StreamOptions,
	on: StreamEvents
) => Promise<Stream>;

/**
 * Start on a fast-connection guess, so the first seconds are sharp, and never drop to a
 * postage stamp. Don't cap to the player's size: a phone held upright would get 360p.
 */
const CONFIG: Partial<HlsConfig> = {
	startLevel: -1,
	capLevelToPlayerSize: false,
	capLevelOnFPSDrop: false,
	minAutoBitrate: 1_200_000,
	abrEwmaDefaultEstimate: 6_000_000,
	abrEwmaDefaultEstimateMax: 10_000_000,
	abrBandWidthFactor: 0.95,
	abrBandWidthUpFactor: 0.85,
	// Half a minute rides out a dip. More is thrown away when someone skips or stops.
	maxBufferLength: 30,
	maxMaxBufferLength: 60,
	backBufferLength: 30,
	// Sources with small holes between segments: step over them.
	maxBufferHole: 0.5,
	startFragPrefetch: true,
	// Subtitles come from the sources' own files, drawn by the page.
	enableWebVTT: false,
	enableIMSC1: false,
	enableCEA708Captions: false
};

const NETWORK_TRIES = 2;
const MEDIA_TRIES = 2;

let loading: Promise<typeof HlsType> | undefined;

/** Gets the HLS engine ahead of time. It is only needed once something plays. */
export function preloadHls(): Promise<typeof HlsType> {
	loading ??= import('hls.js').then(
		(module) => module.default,
		(cause: unknown) => {
			loading = undefined;
			throw cause;
		}
	);
	return loading;
}

export const openStream: OpenStream = async (video, { url, kind, at }, on) => {
	if (kind === 'file' || usesNativeHls(video)) return openNative(video, url, at, on);
	const Hls = await preloadHls();
	if (!Hls.isSupported()) return openNative(video, url, at, on);
	return openHls(Hls, video, url, at, on);
};

function openNative(video: HTMLVideoElement, url: string, at: number, on: StreamEvents): Stream {
	const seek = () => {
		if (at > 0 && Math.abs(video.currentTime - at) > 1) video.currentTime = at;
	};
	const tracks = () => {
		const list = nativeAudio(video);
		if (list.length > 1) {
			on.audioTracks(
				list.map((t, id) => ({ id, label: t.label || t.language, lang: t.language })),
				list.findIndex((t) => t.enabled)
			);
		}
	};
	video.addEventListener('loadedmetadata', seek, { once: true });
	video.addEventListener('loadedmetadata', tracks, { once: true });
	video.src = url;
	video.load();
	return {
		chooseAudio(id) {
			nativeAudio(video).forEach((track, i) => (track.enabled = i === id));
		},
		close() {
			video.removeEventListener('loadedmetadata', seek);
			video.removeEventListener('loadedmetadata', tracks);
			video.removeAttribute('src');
			video.load();
		}
	};
}

type NativeAudioTrack = { label: string; language: string; enabled: boolean };
const nativeAudio = (video: HTMLVideoElement): NativeAudioTrack[] => [
	...((video as unknown as { audioTracks?: ArrayLike<NativeAudioTrack> }).audioTracks
		? Array.from((video as unknown as { audioTracks: ArrayLike<NativeAudioTrack> }).audioTracks)
		: [])
];

function openHls(
	Hls: typeof HlsType,
	video: HTMLVideoElement,
	url: string,
	at: number,
	on: StreamEvents
): Stream {
	const hls = new Hls({ ...CONFIG, startPosition: at > 0 ? at : -1 });
	let network = 0;
	let media = 0;

	hls.on(Hls.Events.ERROR, (_, data: ErrorData) => {
		if (!data.fatal) return;
		if (data.type === Hls.ErrorTypes.NETWORK_ERROR && network++ < NETWORK_TRIES) {
			// Before the manifest is in there is nothing to resume.
			if (hls.levels.length) hls.startLoad();
			else hls.loadSource(url);
		} else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && media++ < MEDIA_TRIES) {
			hls.recoverMediaError();
		} else {
			on.failed();
		}
	});
	// Data is flowing again, so the next cut gets its own tries.
	hls.on(Hls.Events.FRAG_LOADED, () => (network = 0));
	const tracks = () => {
		if (hls.audioTracks.length < 2) return;
		on.audioTracks(
			hls.audioTracks.map((t, id) => ({ id, label: t.name, lang: t.lang ?? '' })),
			hls.audioTrack
		);
	};
	hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, tracks);
	hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, tracks);
	hls.loadSource(url);
	hls.attachMedia(video);
	return {
		chooseAudio: (id) => (hls.audioTrack = id),
		close: () => hls.destroy()
	};
}
