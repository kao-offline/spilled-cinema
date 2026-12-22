import type { PlayerEngine } from './engine.ts';

export type KeyActions = { fullscreen(): void; back(): void };

/** Player shortcuts. Returns true when the key was ours. */
export function playerKey(event: KeyboardEvent, player: PlayerEngine, on: KeyActions): boolean {
	if (event.ctrlKey || event.metaKey || event.altKey) return false;
	const target = event.target as HTMLElement | null;
	if (target?.closest?.('input, textarea, select, [contenteditable]')) return false;
	// Space and Enter press the button that has focus.
	if (event.key === ' ' && target?.closest?.('button, a')) return false;
	const action = {
		' ': () => player.toggle(),
		k: () => player.toggle(),
		ArrowLeft: () => player.seekBy(-10),
		ArrowRight: () => player.seekBy(10),
		ArrowUp: () => player.setVolume(player.video.volume + 0.1),
		ArrowDown: () => player.setVolume(player.video.volume - 0.1),
		f: () => on.fullscreen(),
		m: () => player.setMuted(!player.video.muted),
		c: () => player.toggleSubtitles(),
		n: () => player.next(),
		s: () => player.skip(),
		Escape: () => on.back()
	}[event.key.length === 1 ? event.key.toLowerCase() : event.key];
	if (!action) return false;
	event.preventDefault();
	action();
	return true;
}

export type NowPlaying = { title: string; context?: string; artwork?: string };

/** Lock screen, headset and keyboard media buttons. */
export function mediaSession(player: PlayerEngine, now: NowPlaying): () => void {
	const session = navigator.mediaSession;
	if (!session) return () => {};
	session.metadata = new MediaMetadata({
		title: now.title,
		artist: now.context,
		artwork: now.artwork ? [{ src: now.artwork }] : []
	});
	const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
		['play', () => player.play()],
		['pause', () => player.pause()],
		['seekbackward', (d) => player.seekBy(-(d.seekOffset ?? 10))],
		['seekforward', (d) => player.seekBy(d.seekOffset ?? 10)],
		['seekto', (d) => d.seekTime !== undefined && player.seek(d.seekTime)],
		['nexttrack', () => player.next()]
	];
	const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
		try {
			session.setActionHandler(action, handler);
		} catch {
			// This browser doesn't know that button.
		}
	};
	for (const [action, handler] of handlers) set(action, handler);
	return () => {
		session.metadata = null;
		for (const [action] of handlers) set(action, null);
	};
}
