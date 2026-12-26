/** iPhone and iPad. An iPad says it is a Mac, but no Mac has a touch screen. */
export const isAppleTouch = (nav: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'>) =>
	/iPad|iPhone|iPod/i.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);

/**
 * Whether the browser plays HLS by itself. Only trusted on Apple touch devices:
 * elsewhere hls.js switches quality and recovers better.
 */
export const usesNativeHls = (video: HTMLVideoElement, nav: Navigator = navigator) =>
	isAppleTouch(nav) && video.canPlayType('application/vnd.apple.mpegurl') !== '';

export const isTouch = () => matchMedia('(pointer: coarse)').matches;
