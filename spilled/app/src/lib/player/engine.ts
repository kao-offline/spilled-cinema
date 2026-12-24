import type { Language, Play, Segment, SourcePlayer } from '../api/types.ts';
import { skipOffer, type SkipOffer } from './skips.ts';
import { openStream, type AudioTrack, type OpenStream, type Stream } from './stream.ts';
import {
	preferredSubtitle,
	showSubtitles,
	subtitleChoices,
	type ShownTrack,
	type SubtitleChoice
} from './subtitles.ts';

export type PlayRequest = { lang?: string | null; skip?: readonly string[]; source?: string };

/** One thing to watch, and how to get its streams. */
export type Item = {
	/** Tells one episode from the next. */
	key: string;
	/** Seconds to start at. */
	resume: number;
	/** A source to start with, instead of the best one. */
	source?: string | undefined;
	hasNext: boolean;
	/** Finds a stream that works. Rejects with a message for the viewer. */
	play(request: PlayRequest, signal: AbortSignal): Promise<Play>;
	/** A file on the server or this device: there is no other source to fall back to. */
	single?: boolean;
	players?(): Promise<SourcePlayer[]>;
	segments?(): Promise<Segment[]>;
};

/** What the viewer chose before, for every title. */
export type Memory = {
	get(key: 'lang' | 'subs' | 'subsLang'): string | null;
	set(key: 'lang' | 'subs' | 'subsLang', value: string): void;
};

export type EngineEvents = {
	/** Where we are. `settled` marks a pause or an end, worth saving right away. */
	progress(time: number, duration: number, settled: boolean): void;
	/** The episode is over, or the viewer asked for the next one. */
	next(): void;
};

export type Phase =
	| 'idle'
	/** The server is looking for a source that works. */
	| 'finding'
	/** A stream is known and the first picture is on its way. */
	| 'loading'
	| 'ready'
	/** The server doesn't have this. Trying again won't help. */
	| 'unavailable'
	/** Nothing plays by itself: `players` lists what to try, `message` says why. */
	| 'stuck';

export type PlayerState = {
	phase: Phase;
	message: string;
	paused: boolean;
	ended: boolean;
	/** Waiting for data in the middle of playing. */
	buffering: boolean;
	time: number;
	duration: number;
	/** How far the video is loaded, in seconds. */
	buffered: number;
	volume: number;
	muted: boolean;
	rate: number;
	/** The browser only allowed a silent start: offer "Tap for sound". */
	tapForSound: boolean;
	/** The source is picked for the viewer rather than by them. */
	auto: boolean;
	current: Play | null;
	/** Where a source's own player page starts. */
	startAt: number;
	players: SourcePlayer[];
	/** Sources that did not work here. */
	failed: string[];
	languages: Language[];
	/** The audio language playing, or being switched to. */
	language: string | null;
	switching: boolean;
	audioTracks: AudioTrack[];
	audioTrack: number;
	subtitles: SubtitleChoice[];
	subtitle: string | null;
	subtitleError: string;
	/** The lines to draw right now. */
	cues: string[];
	segments: Segment[];
	skip: SkipOffer | undefined;
	hasNext: boolean;
};

const INITIAL: PlayerState = {
	phase: 'idle',
	message: '',
	paused: true,
	ended: false,
	buffering: false,
	time: 0,
	duration: 0,
	buffered: 0,
	volume: 1,
	muted: false,
	rate: 1,
	tapForSound: false,
	auto: true,
	current: null,
	startAt: 0,
	players: [],
	failed: [],
	languages: [],
	language: null,
	switching: false,
	audioTracks: [],
	audioTrack: -1,
	subtitles: [],
	subtitle: null,
	subtitleError: '',
	cues: [],
	segments: [],
	skip: undefined,
	hasNext: false
};

export type EngineOptions = {
	memory?: Memory;
	open?: OpenStream;
	online?: () => boolean;
};

/** A stream that shows nothing for this long is as broken as one that errors. */
const START_TIMEOUT = 20_000;
/** The same, for one that stops in the middle. */
const STALL_TIMEOUT = 30_000;
/** Switching streams can report an error that is already over. */
const ERROR_GRACE = 1500;
const SAVE_EVERY = 5;
/** Don't resume into the opening seconds or the credits. */
const RESUME_FROM = 20;
const RESUME_BEFORE_END = 45;

const noMemory: Memory = { get: () => null, set: () => {} };

/**
 * Plays an item on a video element: finds a source, keeps the place when the language
 * or source changes, and moves on to the next source when one breaks. Draws nothing.
 * `subscribe` follows the Svelte store contract.
 */
export class PlayerEngine {
	readonly video: HTMLVideoElement;
	/** Whether the next episode starts at the end of this one. */
	autoNext = true;
	#on: EngineEvents;
	#memory: Memory;
	#open: OpenStream;
	#online: () => boolean;

	#state: PlayerState = INITIAL;
	#listeners = new Set<(state: PlayerState) => void>();
	#item: Item | undefined;
	/** Cancels everything that belongs to the current item. */
	#itemAbort = new AbortController();
	/** Cancels the current search for a stream. */
	#findAbort = new AbortController();

	#stream: Stream | undefined;
	/** The source shows its own player. The element is idle, and `pageAt` tells where it is. */
	#page = false;
	/** Counts streams, so a late event of an old one is ignored. */
	#streamId = 0;
	#started = false;
	#skipHosts: string[] = [];
	/** The viewer asked for this language, so don't fall back to another. */
	#strict = false;
	#lang: string | null = null;
	/** The next stream is in the language someone just picked. */
	#chose = false;
	#source: string | undefined;
	/** Where the next stream starts. */
	#at = 0;
	/** `#at` comes from an earlier visit, not from this one. */
	#resuming = false;
	#savedAt = 0;
	#track: ShownTrack | undefined;
	/** The viewer picked the subtitles of this item. */
	#subtitleChosen = false;
	/** The languages of subtitle files that were opened, by address. */
	readonly #written = new Map<string, string>();
	#watchdog: ReturnType<typeof setTimeout> | undefined;
	#wantsPlay = true;
	readonly #cleanup = new AbortController();

	constructor(video: HTMLVideoElement, on: EngineEvents, options: EngineOptions = {}) {
		this.video = video;
		this.#on = on;
		this.#memory = options.memory ?? noMemory;
		this.#open = options.open ?? openStream;
		this.#online = options.online ?? (() => navigator.onLine !== false);
		this.#listen();
	}

	get state(): PlayerState {
		return this.#state;
	}

	subscribe(listener: (state: PlayerState) => void): () => void {
		this.#listeners.add(listener);
		listener(this.#state);
		return () => this.#listeners.delete(listener);
	}

	#set(change: Partial<PlayerState>): void {
		this.#state = { ...this.#state, ...change };
		for (const listener of this.#listeners) listener(this.#state);
	}

	// ------------------------------------------------------------- opening

	/** Starts an item. The element stays, so an episode change keeps sound and fullscreen. */
	load(item: Item): void {
		this.#saveNow();
		this.#stop();
		this.#item = item;
		this.#itemAbort = new AbortController();
		this.#skipHosts = [];
		this.#strict = false;
		this.#source = item.source;
		this.#lang = this.#memory.get('lang');
		this.#at = item.resume > RESUME_FROM ? item.resume : 0;
		this.#resuming = this.#at > 0;
		this.#savedAt = item.resume;
		this.#wantsPlay = true;
		this.#subtitleChosen = false;
		const { volume, muted, tapForSound } = this.#state;
		this.#set({
			...INITIAL,
			volume,
			muted,
			tapForSound,
			rate: this.video.playbackRate,
			hasNext: item.hasNext,
			auto: !item.source,
			language: this.#lang
		});

		const { signal } = this.#itemAbort;
		item.players?.().then(
			(players) => {
				if (signal.aborted) return;
				this.#set({ players: this.#withCurrent(players) });
				this.#refreshSubtitles();
			},
			() => {}
		);
		item.segments?.().then(
			(segments) => {
				if (signal.aborted) return;
				this.#set({ segments });
				this.#updateSkip();
			},
			() => {}
		);
		void this.#find();
	}

	/** The episode list can arrive after the video. */
	setHasNext(hasNext: boolean): void {
		if (!this.#item || this.#item.hasNext === hasNext) return;
		this.#item = { ...this.#item, hasNext };
		this.#set({ hasNext });
		this.#updateSkip();
	}

	/** Leaves: saves the place and frees the element. */
	close(): void {
		this.#saveNow();
		this.#stop();
		this.#item = undefined;
		this.#set({ ...INITIAL, volume: this.#state.volume, muted: this.#state.muted });
	}

	/** For good: the element is somebody else's after this. */
	destroy(): void {
		this.close();
		this.#cleanup.abort();
		this.#listeners.clear();
	}

	#stop(): void {
		this.#itemAbort.abort();
		this.#findAbort.abort();
		this.#closeStream();
		this.#track?.remove();
		this.#track = undefined;
	}

	#closeStream(): void {
		clearTimeout(this.#watchdog);
		this.#streamId++;
		this.#stream?.close();
		this.#stream = undefined;
		this.#started = false;
		this.#page = false;
	}

	// ------------------------------------------------------------- finding

	async #find(): Promise<void> {
		const item = this.#item;
		if (!item) return;
		this.#findAbort.abort();
		const abort = (this.#findAbort = new AbortController());
		// While switching, the old stream keeps playing until the new one is known.
		if (!this.#stream) this.#set({ phase: 'finding', message: '' });

		let play: Play;
		try {
			play = await item.play(
				this.#source
					? { source: this.#source }
					: { lang: this.#lang, skip: [...this.#skipHosts] },
				abort.signal
			);
		} catch (cause) {
			if (abort.signal.aborted) return;
			const { notAvailable, message } = cause as { notAvailable?: boolean; message: string };
			if (notAvailable && !this.#source && !this.#skipHosts.length && !this.#stream) {
				this.#set({ phase: 'unavailable', message, switching: false });
				return;
			}
			this.#notFound(cause instanceof Error ? cause.message : 'Nothing here can be played.');
			return;
		}
		if (abort.signal.aborted) return;
		await this.#start(play);
	}

	#notFound(message: string): void {
		if (this.#source) {
			const id = this.#source;
			this.#source = undefined;
			this.#set({ failed: add(this.#state.failed, id) });
			return this.#stuck(`${message} Choose another source.`);
		}
		if (this.#lang && !this.#strict && !this.#skipHosts.length) {
			// The remembered language may not exist for this title.
			this.#lang = null;
			void this.#find();
			return;
		}
		this.#stuck(message);
	}

	/** Shows a problem. A switch that didn't work out leaves the old stream playing. */
	#stuck(message: string): void {
		if (this.#stream && this.#started) {
			this.#lang = this.#state.current?.language.id ?? null;
			this.#set({ message, switching: false, auto: true, language: this.#lang });
			return;
		}
		this.#set({ phase: 'stuck', message, switching: false });
	}

	async #start(play: Play): Promise<void> {
		if (this.#stream && this.#started) this.#at = this.#time();
		const paused = this.#stream !== undefined && !this.#page && this.video.paused;
		this.#closeStream();
		const id = this.#streamId;
		this.#wantsPlay = !paused;

		this.#lang = play.language.id || this.#lang;
		// Only what someone chose. A film that exists in one language says nothing about the next.
		if (this.#chose && this.#lang && !this.#item?.single) this.#memory.set('lang', this.#lang);
		this.#chose = false;
		this.#set({
			phase: 'loading',
			message: '',
			switching: false,
			buffering: false,
			current: play,
			languages: play.languages,
			language: this.#lang,
			audioTracks: [],
			audioTrack: -1,
			players: this.#withCurrent(this.#state.players, play)
		});
		if (play.kind === 'page') {
			// It plays by itself, and says how far it is if it says anything.
			this.#stream = { chooseAudio: () => {}, close: () => {} };
			this.#started = this.#page = true;
			this.#resuming = false;
			this.#track?.remove();
			this.#track = undefined;
			this.#set({ phase: 'ready', paused: false, startAt: this.#at, time: this.#at, subtitle: null, cues: [], skip: undefined });
			return;
		}
		const { kind } = play;
		this.#refreshSubtitles();
		this.#watch(START_TIMEOUT);

		try {
			const stream = await this.#open(
				this.video,
				{ url: play.stream, kind, at: this.#at },
				{
					failed: () => id === this.#streamId && this.#broken(),
					audioTracks: (audioTracks, audioTrack) =>
						id === this.#streamId && this.#set({ audioTracks, audioTrack })
				}
			);
			if (id !== this.#streamId) return stream.close();
			this.#stream = stream;
			this.video.playbackRate = this.#state.rate;
			// Opening a stream empties the text tracks of the element.
			if (this.#state.subtitle) this.#showSubtitle(this.#state.subtitle);
			if (this.#wantsPlay) await this.#play();
		} catch {
			if (id === this.#streamId) this.#broken();
		}
	}

	/** Players the list doesn't have, because it arrives on its own. */
	#withCurrent(players: SourcePlayer[], play = this.#state.current): SourcePlayer[] {
		if (!play?.id || this.#item?.single || players.some((p) => p.id === play.id)) return players;
		const { id, host, hostLabel, language, subtitles } = play;
		return [...players, { id, host, hostLabel, language, subtitles, provider: '', providerLabel: '' }];
	}

	// ------------------------------------------------------------- failing

	/** The current stream is dead. Move on to the next source by itself if we may. */
	#broken(): void {
		const { current } = this.#state;
		if (!this.#item) return;
		if (!this.#online() && !current?.stream.startsWith('blob:')) {
			// Not the source's fault. Pick up here when the connection is back.
			this.#set({ buffering: true, message: 'You are offline.' });
			addEventListener('online', () => this.retry(), {
				once: true,
				signal: AbortSignal.any([this.#itemAbort.signal, this.#cleanup.signal])
			});
			return;
		}
		if (this.#started) this.#at = this.video.currentTime || this.#at;
		this.#wantsPlay = true;
		this.#closeStream();
		if (this.#item.single) return this.#stuck("This video can't play in this browser.");
		if (current) this.#set({ failed: add(this.#state.failed, current.id) });
		if (!this.#state.auto) {
			return this.#stuck('That source stopped working. Choose another.');
		}
		if (current) this.#skipHosts = add(this.#skipHosts, current.host);
		this.#strict = true;
		void this.#find();
	}

	/** Gives up on a stream that makes no progress for `ms`. */
	#watch(ms: number): void {
		clearTimeout(this.#watchdog);
		const id = this.#streamId;
		this.#watchdog = setTimeout(() => {
			if (id !== this.#streamId) return;
			// A hidden or paused tab is allowed to sit still.
			if (document.hidden || (this.#started && this.video.paused)) return this.#watch(ms);
			this.#broken();
		}, ms);
	}

	// ------------------------------------------------------------- choosing

	/** Same place, other audio. The old audio plays on until the new stream is there. */
	chooseLanguage(id: string): void {
		if (id === this.#state.language && this.#stream) return;
		this.#lang = id;
		this.#chose = true;
		this.#strict = true;
		this.#skipHosts = [];
		this.#source = undefined;
		this.#set({ auto: true, language: id, switching: true });
		void this.#find();
	}

	/** An audio track inside the stream. */
	chooseAudioTrack(id: number): void {
		this.#stream?.chooseAudio(id);
		this.#set({ audioTrack: id });
	}

	choosePlayer(id: string): void {
		this.#source = id;
		this.#set({ auto: false, switching: true });
		void this.#find();
	}

	/** Back to picking the source by itself, with a clean slate. */
	chooseAuto(): void {
		this.#source = undefined;
		this.#skipHosts = [];
		this.#strict = false;
		this.#set({ auto: true, failed: [], switching: true });
		void this.#find();
	}

	/** Tries again from the same place. */
	retry(): void {
		if (this.#started) this.#at = this.#time() || this.#at;
		this.#closeStream();
		if (this.#state.auto) this.#skipHosts = [];
		void this.#find();
	}

	// ------------------------------------------------------------- subtitles

	#refreshSubtitles(): void {
		const { players, current, subtitle } = this.#state;
		const subtitles = subtitleChoices(players, current ?? undefined, this.#written);
		this.#set({ subtitles });
		if (!current || this.#subtitleChosen || current.kind === 'page') return;
		const lang = this.#memory.get('subsLang');
		// Already right, or as right as it was before the full list came.
		if (subtitle && (!lang || subtitles.find((s) => s.id === subtitle)?.lang === lang)) return;
		const wanted = preferredSubtitle(subtitles, current, {
			off: this.#memory.get('subs') === 'off',
			lang
		});
		if (wanted && wanted !== subtitle) this.#showSubtitle(wanted);
	}

	chooseSubtitle(id: string | null): void {
		this.#subtitleChosen = true;
		const choice = this.#state.subtitles.find((s) => s.id === id);
		this.#memory.set('subs', choice ? 'on' : 'off');
		if (choice) this.#memory.set('subsLang', choice.lang);
		this.#showSubtitle(choice?.id ?? null);
	}

	/** On or off, in the language used last. */
	toggleSubtitles(): void {
		const { subtitle, subtitles } = this.#state;
		if (subtitle) return this.chooseSubtitle(null);
		const lang = this.#memory.get('subsLang');
		const choice = subtitles.find((s) => s.lang === lang) ?? subtitles[0];
		if (choice) this.chooseSubtitle(choice.id);
	}

	#showSubtitle(id: string | null): void {
		this.#track?.remove();
		this.#track = undefined;
		const choice = this.#state.subtitles.find((s) => s.id === id);
		this.#set({ subtitle: choice?.id ?? null, subtitleError: '', cues: [] });
		if (!choice) return;
		this.#track = showSubtitles(this.video, choice, {
			cues: (cues) => this.#set({ cues }),
			language: (lang) => {
				this.#written.set(choice.url, lang);
				const { players, current } = this.#state;
				this.#set({ subtitles: subtitleChoices(players, current ?? undefined, this.#written) });
			},
			// Captions never get in the way of the picture.
			error: (subtitleError) => this.#set({ subtitle: null, subtitleError })
		});
	}

	/** The browser's own player or picture-in-picture draws the lines itself. */
	nativeSubtitles(on: boolean): void {
		this.#track?.native(on);
	}

	// ------------------------------------------------------------- controls

	toggle(): void {
		if (this.#page) return;
		if (this.video.paused) this.play();
		else this.pause();
	}

	play(): void {
		this.#wantsPlay = true;
		if (this.#stream && !this.#page) void this.#play();
	}

	pause(): void {
		this.#wantsPlay = false;
		this.video.pause();
	}

	async #play(): Promise<void> {
		try {
			await this.video.play();
		} catch (cause) {
			if ((cause as Error | undefined)?.name !== 'NotAllowedError') return;
			// Sound needs a tap. A silent start beats a play button.
			this.video.muted = true;
			try {
				await this.video.play();
				this.#set({ tapForSound: true });
			} catch {
				// Not even silent: wait for a tap on play.
				this.video.muted = false;
				this.#ready();
			}
		}
	}

	seek(time: number): void {
		if (this.#page) return;
		const end = this.#state.duration || Infinity;
		const to = Math.min(Math.max(0, time), end);
		this.video.currentTime = to;
		this.#set({ time: to, ended: false });
		this.#updateSkip();
	}

	seekBy(seconds: number): void {
		this.seek(this.video.currentTime + seconds);
	}

	setMuted(muted: boolean): void {
		this.video.muted = muted;
		if (!muted) this.#set({ tapForSound: false });
	}

	setVolume(volume: number): void {
		this.video.volume = Math.min(1, Math.max(0, volume));
		if (volume > 0) this.setMuted(false);
	}

	setRate(rate: number): void {
		this.video.playbackRate = rate;
		this.#set({ rate });
	}

	/** A source's own player page tells where it is. */
	pageAt(time: number, duration: number): void {
		if (!this.#page || !(time >= 0) || !(duration > 0) || time > duration + 5) return;
		// It says 0 until it has begun, which must not lose the place.
		if (!time && this.#state.time) return;
		this.#set({ time, duration });
		if (Math.abs(time - this.#savedAt) >= SAVE_EVERY) this.#save(false);
	}

	/** Takes the offer of the skip button. */
	skip(): void {
		const offer = this.#state.skip;
		if (!offer) return;
		if (offer.to === 'next') this.next();
		else this.seek(offer.to);
	}

	next(): void {
		if (!this.#item?.hasNext) return;
		this.#saveNow();
		this.#on.next();
	}

	// ------------------------------------------------------------- the element

	#listen(): void {
		const { video } = this;
		const { signal } = this.#cleanup;
		const on = (type: keyof HTMLMediaElementEventMap, handler: () => void) =>
			video.addEventListener(type, () => this.#item && handler(), { signal });

		on('loadedmetadata', () => {
			const { duration } = video;
			// Known only now: a place inside the credits starts over.
			if (this.#resuming && Number.isFinite(duration) && this.#at > duration - RESUME_BEFORE_END) {
				this.#at = 0;
				video.currentTime = 0;
			}
		});
		on('loadeddata', () => this.#ready());
		on('playing', () => {
			this.#ready();
			// The tap that led here may have started the element before anyone listened for `play`.
			this.#set({ buffering: false, paused: video.paused });
		});
		on('timeupdate', () => this.#tick());
		// Between two streams there is no length. Keep showing the last one.
		on('durationchange', () => length(video) && this.#set({ duration: length(video) }));
		on('progress', () => this.#set({ buffered: bufferedTo(video) }));
		on('waiting', () => {
			if (!this.#started) return;
			this.#set({ buffering: true });
			this.#watch(STALL_TIMEOUT);
		});
		on('seeked', () => this.#set({ time: video.currentTime }));
		on('play', () => this.#set({ paused: false, ended: false }));
		on('pause', () => {
			this.#set({ paused: true });
			// Closing a stream also pauses.
			if (this.#started && !video.ended) this.#saveNow();
		});
		on('volumechange', () => {
			this.#set({ volume: video.volume, muted: video.muted });
			if (!video.muted) this.#set({ tapForSound: false });
		});
		on('ratechange', () => this.#set({ rate: video.playbackRate }));
		on('ended', () => {
			this.#set({ ended: true, paused: true });
			this.#saveNow();
			if (this.#item?.hasNext && this.autoNext) this.#on.next();
		});
		on('error', () => {
			const id = this.#streamId;
			setTimeout(() => {
				if (id === this.#streamId && this.#stream && video.error) this.#broken();
			}, ERROR_GRACE);
		});
	}

	#ready(): void {
		if (!this.#stream && !this.video.readyState) return;
		if (!this.#started) {
			this.#started = true;
			this.#resuming = false;
			performance.mark?.('spilled:first-frame');
		}
		clearTimeout(this.#watchdog);
		if (this.#state.phase !== 'ready') this.#set({ phase: 'ready', message: '' });
	}

	#tick(): void {
		const time = this.video.currentTime;
		if (!this.#started || this.#state.phase !== 'ready') return;
		const moved = time !== this.#state.time;
		if (moved && !this.video.seeking) clearTimeout(this.#watchdog);
		this.#set({
			time,
			duration: length(this.video),
			buffered: bufferedTo(this.video),
			...(moved && this.#state.buffering ? { buffering: false } : {})
		});
		this.#updateSkip();
		if (Math.abs(time - this.#savedAt) >= SAVE_EVERY) this.#save(false);
	}

	#updateSkip(): void {
		const { segments, time, hasNext, skip } = this.#state;
		if (this.#page) return;
		const next = skipOffer(segments, time, hasNext);
		if (next?.label !== skip?.label || next?.to !== skip?.to) this.#set({ skip: next });
	}

	#time(): number {
		return this.#page ? this.#state.time : this.video.currentTime;
	}

	#saveNow(): void {
		if (this.#item && this.#started) this.#save(true);
	}

	#save(settled: boolean): void {
		const duration = this.#page ? this.#state.duration : length(this.video);
		const time = this.#time();
		if (time < 1 || !duration) return;
		this.#savedAt = time;
		this.#on.progress(Math.floor(time), Math.floor(duration), settled);
	}
}

const add = (list: string[], value: string) => (list.includes(value) ? list : [...list, value]);

/** 0 while unknown, and for live streams. */
const length = (video: HTMLVideoElement) => (Number.isFinite(video.duration) ? video.duration : 0);

function bufferedTo(video: HTMLVideoElement): number {
	const { buffered, currentTime } = video;
	for (let i = 0; i < buffered.length; i++) {
		if (buffered.start(i) <= currentTime + 0.5 && buffered.end(i) >= currentTime) {
			return buffered.end(i);
		}
	}
	return currentTime;
}
