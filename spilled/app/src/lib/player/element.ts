let video: HTMLVideoElement | undefined;
let unlocked = false;

/**
 * The one video element of the tab. A phone allows sound only on an element that was
 * started by a tap, so the element that got the tap has to be the one that plays.
 */
export function playerVideo(): HTMLVideoElement {
	if (!video) {
		video = document.createElement('video');
		video.playsInline = true;
		video.preload = 'auto';
		video.setAttribute('webkit-playsinline', '');
	}
	return video;
}

/** Call this in the tap that leads to playing, before the stream is known. */
export function unlockVideo(): void {
	if (unlocked) return;
	const element = playerVideo();
	if (element.src) return;
	unlocked = true;
	// Rejects because there is nothing to play yet. The permission stays.
	element.play().catch(() => {});
}
