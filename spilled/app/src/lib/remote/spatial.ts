export type Direction = 'up' | 'down' | 'left' | 'right';
export type Box = { left: number; top: number; right: number; bottom: number };

const FOCUSABLE =
	'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

/** Being off to the side counts more than being far ahead. */
const SIDEWAYS = 3;

/** The best next stop from `from`, as an index into `boxes`. */
export function nearest(from: Box, boxes: readonly Box[], direction: Direction): number {
	const vertical = direction === 'up' || direction === 'down';
	const forward = direction === 'down' || direction === 'right';
	const [start, end] = vertical ? (['top', 'bottom'] as const) : (['left', 'right'] as const);
	const [side, otherSide] = vertical ? (['left', 'right'] as const) : (['top', 'bottom'] as const);
	let best = -1;
	let bestScore = Infinity;
	boxes.forEach((box, i) => {
		const centre = (b: Box) => (b[start] + b[end]) / 2;
		const ahead = forward ? centre(box) - centre(from) : centre(from) - centre(box);
		if (ahead <= 1) return;
		const gap = Math.max(0, forward ? box[start] - from[end] : from[start] - box[end]);
		// 0 when the two overlap, so a wide row keeps its column.
		const off = Math.max(0, box[side] - from[otherSide], from[side] - box[otherSide]);
		const drift = Math.abs(box[side] - from[side]) * 0.1;
		const score = gap + off * SIDEWAYS + drift;
		if (score < bestScore) {
			bestScore = score;
			best = i;
		}
	});
	return best;
}

/** Moves focus the way an arrow key on a TV remote should. */
export function moveFocus(direction: Direction, root: ParentNode = document, held = false): boolean {
	// An open dialog keeps the focus.
	const scope = document.querySelector('[aria-modal="true"]') ?? root;
	const all = [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
		(el) => el.tabIndex >= 0 && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible'
	);
	const current = document.activeElement as HTMLElement | null;
	if (!current || !all.includes(current)) {
		all.find((el) => el.getBoundingClientRect().bottom > 0)?.focus();
		return all.length > 0;
	}
	const others = all.filter((el) => el !== current);
	const i = nearest(
		current.getBoundingClientRect(),
		others.map((el) => el.getBoundingClientRect()),
		direction
	);
	const next = others[i];
	if (!next) return false;
	next.focus({ preventScroll: true });
	// In the middle, so what is above and below shows too.
	// While a button is held, a smooth scroll would never catch up.
	next.scrollIntoView({ block: 'center', inline: 'center', behavior: held ? 'instant' : 'smooth' });
	return true;
}
