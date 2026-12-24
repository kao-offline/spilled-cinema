import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Play, SourcePlayer } from '../../src/lib/api/types.ts';
import { PlayerEngine, type Item, type PlayRequest } from '../../src/lib/player/engine.ts';
import type { StreamEvents, StreamOptions } from '../../src/lib/player/stream.ts';

const LANGUAGES = [
	{ id: 'cs-dub', label: 'Czech' },
	{ id: 'en-sub', label: 'English' }
];
const HOSTS = ['alpha', 'beta'];

const play = (host: string, lang: string): Play => ({
	id: `${host}-${lang}`,
	host,
	hostLabel: host,
	kind: 'hls',
	stream: `/media/${host}/${lang}.m3u8`,
	language: LANGUAGES.find((l) => l.id === lang)!,
	languages: LANGUAGES,
	subtitles: [{ label: lang === 'cs-dub' ? 'Czech' : 'English', url: `/${host}.vtt`, default: false }]
});

/** The server's rule: the asked language or an error, never a host on the skip list. */
function source({ lang, skip = [], source: id }: PlayRequest): Play {
	if (id) {
		const [host, ...rest] = id.split('-');
		return play(host!, rest.join('-'));
	}
	const host = HOSTS.find((h) => !skip.includes(h));
	if (!host) throw new Error('No working source.');
	if (lang && !LANGUAGES.some((l) => l.id === lang)) throw new Error('Not in that language.');
	return play(host, lang ?? 'cs-dub');
}

function fakeVideo(duration = 1000) {
	const video = document.createElement('video');
	const fake = { currentTime: 0, duration: NaN, paused: true, readyState: 0, blocked: 0 };
	for (const key of ['currentTime', 'duration', 'paused', 'readyState'] as const) {
		Object.defineProperty(video, key, {
			get: () => fake[key],
			set: (value) => ((fake as Record<string, unknown>)[key] = value)
		});
	}
	const fire = (type: string) => video.dispatchEvent(new Event(type));
	video.play = async () => {
		if (fake.blocked > (video.muted ? 1 : 0)) throw new DOMException('no', 'NotAllowedError');
		fake.paused = false;
		fire('play');
	};
	video.pause = () => {
		fake.paused = true;
		fire('pause');
	};
	return {
		video,
		fake,
		fire,
		/** The stream delivers its first picture. */
		show(at: number) {
			fake.currentTime = at;
			fake.duration = duration;
			fake.readyState = 4;
			for (const type of ['loadedmetadata', 'durationchange', 'loadeddata', 'playing']) fire(type);
		},
		watchTo(time: number) {
			fake.currentTime = time;
			fire('timeupdate');
		}
	};
}

function setup(prefs: Record<string, string> = {}) {
	const screen = fakeVideo();
	const streams: (StreamOptions & { on: StreamEvents; closed: boolean })[] = [];
	const saved: [number, number, boolean][] = [];
	const next = vi.fn();
	const online = { value: true };
	const engine = new PlayerEngine(
		screen.video,
		{ progress: (...args) => saved.push(args), next },
		{
			memory: { get: (key) => prefs[key] ?? null, set: (key, value) => (prefs[key] = value) },
			online: () => online.value,
			open: async (_, options, on) => {
				const stream = { ...options, on, closed: false };
				streams.push(stream);
				return { chooseAudio: vi.fn(), close: () => (stream.closed = true) };
			}
		}
	);
	const asked: PlayRequest[] = [];
	const item = (change: Partial<Item> = {}): Item => ({
		key: 'a',
		resume: 0,
		hasNext: true,
		play: async (request) => {
			asked.push(request);
			return source(request);
		},
		...change
	});
	const opened = (count: number) => vi.waitFor(() => expect(streams).toHaveLength(count));
	return { ...screen, engine, streams, saved, next, online, asked, item, opened, prefs };
}

beforeEach(() => {
	// jsdom has no text tracks. The browser tests cover drawing the lines.
	vi.stubGlobal('fetch', () => new Promise(() => {}));
});
afterEach(() => void vi.unstubAllGlobals());

describe('starting', () => {
	it('plays from the start, and resumes past the first seconds only', async () => {
		const p = setup();
		p.engine.load(p.item({ resume: 12 }));
		expect(p.engine.state.phase).toBe('finding');
		await p.opened(1);
		expect(p.streams[0]).toMatchObject({ at: 0, url: '/media/alpha/cs-dub.m3u8' });
		p.show(0);
		expect(p.engine.state).toMatchObject({ phase: 'ready', paused: false, duration: 1000 });

		p.engine.load(p.item({ key: 'b', resume: 300 }));
		await p.opened(2);
		expect(p.streams[1]!.at).toBe(300);
		expect(p.streams[0]!.closed).toBe(true);
	});

	it('knows it plays when the tap had started the video already', async () => {
		const p = setup();
		p.fake.paused = false;
		p.video.play = async () => {};
		p.engine.load(p.item());
		await p.opened(1);
		p.show(0);
		expect(p.engine.state).toMatchObject({ phase: 'ready', paused: false });
	});

	it('starts over when the saved place is in the credits', async () => {
		const p = setup();
		p.engine.load(p.item({ resume: 980 }));
		await p.opened(1);
		p.show(980);
		expect(p.fake.currentTime).toBe(0);
	});

	it('starts silent when the browser wants a tap for sound', async () => {
		const p = setup();
		p.fake.blocked = 1;
		p.engine.load(p.item());
		await vi.waitFor(() => expect(p.engine.state.tapForSound).toBe(true));
		expect(p.video.muted).toBe(true);
		p.engine.setMuted(false);
		expect(p.engine.state.tapForSound).toBe(false);
	});

	it('forgets a remembered language this title does not have', async () => {
		const p = setup({ lang: 'pl-dub' });
		p.engine.load(p.item());
		await p.opened(1);
		expect(p.asked.map((r) => r.lang)).toEqual(['pl-dub', null]);
		expect(p.engine.state.language).toBe('cs-dub');
	});

	it('ignores an answer for an episode already left', async () => {
		const p = setup();
		let answer!: (p: Play) => void;
		p.engine.load(p.item({ play: () => new Promise((resolve) => (answer = resolve)) }));
		p.engine.load(p.item({ key: 'b' }));
		await p.opened(1);
		answer(play('beta', 'en-sub'));
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(p.streams).toHaveLength(1);
	});
});

describe('switching the language', () => {
	it('keeps the place, and the old audio until the new stream is known', async () => {
		const p = setup();
		p.engine.load(p.item());
		await p.opened(1);
		p.show(0);
		p.watchTo(421.5);
		p.engine.chooseLanguage('en-sub');
		expect(p.engine.state).toMatchObject({ language: 'en-sub', switching: true, phase: 'ready' });
		expect(p.streams[0]!.closed).toBe(false);
		await p.opened(2);
		expect(p.streams[1]).toMatchObject({ at: 421.5, url: '/media/alpha/en-sub.m3u8' });
		expect(p.streams[0]!.closed).toBe(true);
		expect(p.prefs.lang).toBe('en-sub');
	});

	it('stays paused when it was paused', async () => {
		const p = setup();
		p.engine.load(p.item());
		await p.opened(1);
		p.show(50);
		p.engine.pause();
		p.engine.chooseLanguage('en-sub');
		await p.opened(2);
		p.show(50);
		expect(p.fake.paused).toBe(true);
	});

	it('leaves the old stream playing when the new language fails', async () => {
		const p = setup();
		p.engine.load(p.item());
		await p.opened(1);
		p.show(50);
		p.engine.chooseLanguage('xx');
		await vi.waitFor(() => expect(p.engine.state.switching).toBe(false));
		expect(p.engine.state).toMatchObject({
			phase: 'ready',
			language: 'cs-dub',
			message: 'Not in that language.'
		});
		expect(p.streams[0]!.closed).toBe(false);
	});
});

describe('a broken source', () => {
	it('is followed by the next one at the same place', async () => {
		const p = setup();
		p.engine.load(p.item());
		await p.opened(1);
		p.show(0);
		p.watchTo(200);
		p.streams[0]!.on.failed();
		await p.opened(2);
		expect(p.asked[1]).toEqual({ lang: 'cs-dub', skip: ['alpha'] });
		expect(p.streams[1]).toMatchObject({ at: 200, url: '/media/beta/cs-dub.m3u8' });
		expect(p.engine.state.failed).toEqual(['alpha-cs-dub']);
	});

	it('is something else than a title the server does not have', async () => {
		const p = setup();
		const missing = Object.assign(new Error("This isn't in your files."), { notAvailable: true });
		p.engine.load({ ...p.item(), play: () => Promise.reject(missing) });
		await vi.waitFor(() => expect(p.engine.state.phase).toBe('unavailable'));
		expect(p.engine.state.message).toBe("This isn't in your files.");
		expect(p.streams).toHaveLength(0);
	});

	it('says so when nothing is left, and can try again', async () => {
		const p = setup();
		p.engine.load(p.item());
		await p.opened(1);
		p.streams[0]!.on.failed();
		await p.opened(2);
		p.streams[1]!.on.failed();
		await vi.waitFor(() => expect(p.engine.state.phase).toBe('stuck'));
		expect(p.engine.state.message).toBe('No working source.');
		p.engine.retry();
		await p.opened(3);
		expect(p.streams[2]!.url).toBe('/media/alpha/cs-dub.m3u8');
	});

	it('is not replaced behind the back of someone who picked it', async () => {
		const p = setup();
		p.engine.load(p.item());
		await p.opened(1);
		p.show(10);
		p.engine.choosePlayer('beta-en-sub');
		await p.opened(2);
		p.streams[1]!.on.failed();
		expect(p.engine.state).toMatchObject({ phase: 'stuck', auto: false });
		expect(p.asked).toHaveLength(2);
	});

	it('is not blamed when the connection is gone', async () => {
		const p = setup();
		p.engine.load(p.item());
		await p.opened(1);
		p.show(0);
		p.watchTo(77);
		p.online.value = false;
		p.streams[0]!.on.failed();
		expect(p.engine.state).toMatchObject({ message: 'You are offline.', failed: [] });
		p.online.value = true;
		dispatchEvent(new Event('online'));
		await p.opened(2);
		expect(p.streams[1]).toMatchObject({ at: 77, url: '/media/alpha/cs-dub.m3u8' });
	});

	it('is given up on when no picture ever comes', async () => {
		vi.useFakeTimers();
		try {
			const p = setup();
			p.engine.load(p.item());
			await vi.advanceTimersByTimeAsync(20_100);
			expect(p.streams.map((s) => s.url)).toContain('/media/beta/cs-dub.m3u8');
		} finally {
			vi.useRealTimers();
		}
	});

	it('late errors of a closed stream change nothing', async () => {
		const p = setup();
		p.engine.load(p.item());
		await p.opened(1);
		p.show(5);
		p.engine.chooseLanguage('en-sub');
		await p.opened(2);
		p.streams[0]!.on.failed();
		expect(p.engine.state.failed).toEqual([]);
	});
});

describe('progress', () => {
	it('is saved every few seconds, on pause, and when leaving', async () => {
		const p = setup();
		p.engine.load(p.item());
		await p.opened(1);
		p.show(0);
		for (let t = 1; t <= 11; t++) p.watchTo(t);
		expect(p.saved).toEqual([
			[5, 1000, false],
			[10, 1000, false]
		]);
		p.engine.pause();
		expect(p.saved.at(-1)).toEqual([11, 1000, true]);
		p.watchTo(13);
		p.engine.close();
		expect(p.saved.at(-1)).toEqual([13, 1000, true]);
	});

	it('is not overwritten before the video has started', async () => {
		const p = setup();
		p.engine.load(p.item({ resume: 400 }));
		await p.opened(1);
		p.engine.close();
		expect(p.saved).toEqual([]);
	});
});

describe('the end', () => {
	it('moves on to the next episode, or stops at the last', async () => {
		const p = setup();
		p.engine.load(p.item());
		await p.opened(1);
		p.show(999);
		p.fire('ended');
		expect(p.next).toHaveBeenCalledOnce();
		p.engine.load(p.item({ key: 'b', hasNext: false }));
		await p.opened(2);
		p.show(999);
		p.fire('ended');
		expect(p.next).toHaveBeenCalledOnce();
		expect(p.engine.state.ended).toBe(true);
	});

	it('skips the intro and offers the next episode over the credits', async () => {
		const p = setup();
		const segments = async () => [
			{ start: 10, end: 40, type: 'intro' as const },
			{ start: 900, end: null, type: 'credits' as const }
		];
		p.engine.load(p.item({ segments }));
		await p.opened(1);
		p.show(0);
		p.watchTo(12);
		expect(p.engine.state.skip?.label).toBe('Skip intro');
		p.engine.skip();
		expect(p.fake.currentTime).toBe(40);
		expect(p.engine.state.skip).toBeUndefined();
		p.watchTo(905);
		p.engine.skip();
		expect(p.next).toHaveBeenCalledOnce();
	});
});

describe('subtitles', () => {
	const players = async () =>
		HOSTS.flatMap((h) => LANGUAGES.map((l) => play(h, l.id) as unknown as SourcePlayer));

	it('remember being turned off, also for the next episode', async () => {
		const p = setup({ lang: 'en-sub', subs: 'on', subsLang: 'en' });
		p.engine.load(p.item({ players }));
		await vi.waitFor(() => expect(p.engine.state.subtitle).toBeTruthy());
		p.engine.chooseSubtitle(null);
		expect(p.prefs.subs).toBe('off');
		p.engine.load(p.item({ key: 'b', players }));
		await p.opened(2);
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(p.engine.state.subtitles.length).toBeGreaterThan(0);
		expect(p.engine.state.subtitle).toBeNull();
	});
});

describe("a source's own player page", () => {
	const page = (p: ReturnType<typeof setup>) =>
		p.item({
			resume: 600,
			play: async ({ source: id }) =>
				id ? play('beta', 'cs-dub') : { ...play('alpha', 'en-sub'), kind: 'page', stream: 'https://player.example/1' }
		});
	it('opens no stream, starts at the saved place and saves what the page says', async () => {
		const p = setup();
		p.engine.load(page(p));
		await vi.waitFor(() => expect(p.engine.state.phase).toBe('ready'));
		expect(p.streams).toHaveLength(0);
		expect(p.engine.state).toMatchObject({ startAt: 600, paused: false });
		p.engine.pageAt(0, 7000);
		expect(p.engine.state.time).toBe(600);
		p.engine.pageAt(610, 7000);
		expect(p.saved).toEqual([[610, 7000, false]]);
	});
	it('hands its place to the stream that is chosen next', async () => {
		const p = setup();
		p.engine.load(page(p));
		await vi.waitFor(() => expect(p.engine.state.phase).toBe('ready'));
		p.engine.pageAt(900, 7000);
		p.engine.choosePlayer('beta-cs-dub');
		await p.opened(1);
		expect(p.streams[0]).toMatchObject({ at: 900, kind: 'hls' });
		p.show(900);
		expect(p.fake.paused).toBe(false);
	});
});
