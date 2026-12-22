/**
 * Fullscreen that turns sideways like YouTube, also when the phone is locked upright.
 *
 * - Where a page may go fullscreen (Android, iPad, computers): real fullscreen, with
 *   the screen locked to landscape on phones.
 * - On iPhone, where only the bare video could: the player covers the page and is
 *   turned by a quarter when the page is upright.
 */

export type ScreenState = {
	mode: 'off' | 'element' | 'page';
	/** The player is drawn a quarter turn clockwise. */
	turned: boolean;
	landscape: boolean;
};

type Webkit = {
	webkitRequestFullscreen?: () => Promise<void> | void;
	webkitExitFullscreen?: () => Promise<void> | void;
	webkitFullscreenElement?: Element | null;
};
type Orientation = ScreenOrientation & { lock?: (to: 'landscape') => Promise<void> };

const COVER: Partial<CSSStyleDeclaration> = {
	position: 'fixed',
	inset: '0',
	zIndex: '2147483000',
	margin: '0'
};
/** Upright page, sideways player: as wide as the page is high, turned about its corner. */
const TURN: Partial<CSSStyleDeclaration> = {
	inset: '0 auto auto 0',
	width: '100dvh',
	height: '100dvw',
	transformOrigin: '0 0',
	transform: 'translateX(100dvw) rotate(90deg)'
};
const PROPERTIES = [...new Set([...Object.keys(COVER), ...Object.keys(TURN)])] as (keyof typeof COVER)[];

export class PlayerScreen {
	readonly #root: HTMLElement;
	readonly #onchange: (state: ScreenState) => void;
	readonly #cleanup = new AbortController();
	#page = false;
	/** Turning the phone opened it, so turning it back closes it. */
	#byTurning = false;

	constructor(root: HTMLElement, onchange: (state: ScreenState) => void) {
		this.#root = root;
		this.#onchange = onchange;
		const { signal } = this.#cleanup;
		const update = () => this.#update();
		document.addEventListener('fullscreenchange', update, { signal });
		document.addEventListener('webkitfullscreenchange', update, { signal });
		addEventListener('resize', update, { signal });
		screen.orientation?.addEventListener('change', () => this.#turned(), { signal });
		this.#update();
	}

	get state(): ScreenState {
		const upright = innerHeight > innerWidth;
		const mode = this.#element() === this.#root ? 'element' : this.#page ? 'page' : 'off';
		const turned = mode === 'page' && upright;
		return { mode, turned, landscape: turned || !upright };
	}

	toggle(): void {
		if (this.state.mode === 'off') void this.enter();
		else void this.exit();
	}

	async enter(): Promise<void> {
		this.#byTurning = false;
		const root = this.#root as HTMLElement & Webkit;
		const request = root.requestFullscreen ?? root.webkitRequestFullscreen;
		if (request) {
			try {
				await request.call(root, { navigationUI: 'hide' });
				await (screen.orientation as Orientation | undefined)?.lock?.('landscape');
				return;
			} catch {
				// Computers can't lock the screen, and that is fine. Not getting
				// fullscreen at all falls through to covering the page.
				if (this.#element()) return;
			}
		}
		this.#page = true;
		this.#update();
	}

	async exit(): Promise<void> {
		this.#byTurning = false;
		this.#page = false;
		if (this.#element()) {
			const doc = document as Document & Webkit;
			try {
				screen.orientation?.unlock?.();
				await (doc.exitFullscreen ?? doc.webkitExitFullscreen)?.call(doc);
			} catch {
				// Already closed by the system.
			}
		}
		this.#update();
	}

	destroy(): void {
		this.#cleanup.abort();
		void this.exit();
		for (const property of PROPERTIES) this.#root.style[property as 'inset'] = '';
		document.documentElement.style.overflow = '';
	}

	/** Where a touch lands on the player, whichever way it is turned. From 0 to 1. */
	locate(clientX: number, clientY: number): { x: number; y: number } {
		const box = this.#root.getBoundingClientRect();
		return locate(clientX - box.left, clientY - box.top, box.width, box.height, this.state.turned);
	}

	#element(): Element | null | undefined {
		return document.fullscreenElement ?? (document as Document & Webkit).webkitFullscreenElement;
	}

	/** The phone was turned. Sideways fills the screen, upright gives the page back. */
	#turned(): void {
		if (!matchMedia('(pointer: coarse)').matches) return;
		const sideways = screen.orientation.type.startsWith('landscape');
		if (sideways && this.state.mode === 'off') {
			void this.enter().then(() => {
				this.#byTurning = true;
				// Locked now, the page would never hear about turning back.
				screen.orientation.unlock?.();
			});
		} else if (!sideways && this.#byTurning) {
			void this.exit();
		}
	}

	#update(): void {
		const { state } = this;
		const { style } = this.#root;
		const wanted = state.mode === 'page' ? { ...COVER, ...(state.turned ? TURN : {}) } : {};
		for (const property of PROPERTIES) {
			style[property as 'inset'] = (wanted[property] as string | undefined) ?? '';
		}
		document.documentElement.style.overflow = state.mode === 'page' ? 'hidden' : '';
		this.#onchange(state);
	}
}

/** Pure part of `PlayerScreen.locate`. A quarter turn clockwise puts the top on the right. */
export function locate(x: number, y: number, width: number, height: number, turned: boolean) {
	return turned ? { x: y / height, y: 1 - x / width } : { x: x / width, y: y / height };
}

export type FitChoice = 'auto' | 'fill' | 'fit';

/** Whether the picture fills the screen. By itself only on a touch screen held sideways. */
export const fills = (choice: FitChoice, touch: boolean, landscape: boolean) =>
	choice === 'fill' || (choice === 'auto' && touch && landscape);

/** Pinch out to fill, pinch in for the whole picture. */
export function onPinch(root: HTMLElement, change: (fill: boolean) => void): () => void {
	const abort = new AbortController();
	const options = { passive: true, signal: abort.signal };
	const distance = ({ touches: [a, b] }: TouchEvent) =>
		a && b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0;
	let from = 0;
	root.addEventListener('touchstart', (e) => (from = e.touches.length === 2 ? distance(e) : 0), options);
	root.addEventListener(
		'touchmove',
		(e) => {
			if (!from || e.touches.length !== 2) return;
			const ratio = distance(e) / from;
			if (ratio > 0.87 && ratio < 1.15) return;
			change(ratio > 1);
			from = 0;
		},
		options
	);
	return () => abort.abort();
}
