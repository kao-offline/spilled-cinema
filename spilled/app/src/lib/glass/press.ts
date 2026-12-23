import type { Attachment } from 'svelte/attachments';
import { SPRINGS, SWELL } from '../design/theme.ts';
import { Spring, animate, reducedMotion } from './spring.ts';

/**
 * Swells and lights up where it is touched, leans after the finger, and springs back.
 * `light` is the part that lights up: on the whole piece, each frame would restyle its text.
 */
export function press(light: () => HTMLElement | undefined, swell = SWELL): Attachment<HTMLElement> {
	return (element) => {
		const down = new Spring(0, SPRINGS.press);
		const leanX = new Spring(0, SPRINGS.press);
		const leanY = new Spring(0, SPRINGS.press);
		let from: { x: number; y: number } | undefined;

		const step = (seconds: number) => {
			const moving = [down.step(seconds), leanX.step(seconds, 0.05), leanY.step(seconds, 0.05)].some(Boolean);
			light()?.style.setProperty('--glow', String(Math.max(0, Math.min(1, down.value))));
			if (reducedMotion()) return moving;
			// Pulled sideways it gets longer and thinner, like something soft.
			const { offsetWidth: width, offsetHeight: height } = element;
			const alongX = Math.abs(leanX.value) / width;
			const alongY = Math.abs(leanY.value) / height;
			const scale = 1 + down.value * Math.min(swell, 8 / width);
			element.style.transform =
				moving || down.target
					? `translate(${leanX.value}px, ${leanY.value}px) scale(${scale + alongX - alongY / 2}, ${scale + alongY - alongX / 2})`
					: '';
			return moving;
		};
		const place = (event: PointerEvent) => {
			const box = element.getBoundingClientRect();
			light()?.style.setProperty('--at-x', `${event.clientX - box.x}px`);
			light()?.style.setProperty('--at-y', `${event.clientY - box.y}px`);
		};
		const start = (event: PointerEvent) => {
			if (event.button) return;
			from = { x: event.clientX, y: event.clientY };
			place(event);
			for (const spring of [down, leanX, leanY]) spring.feel = SPRINGS.press;
			down.target = 1;
			animate(step);
		};
		const move = (event: PointerEvent) => {
			if (!from) return;
			place(event);
			leanX.target = soft(event.clientX - from.x);
			leanY.target = soft(event.clientY - from.y);
			animate(step);
		};
		const end = () => {
			if (!from) return;
			from = undefined;
			for (const spring of [down, leanX, leanY]) {
				spring.feel = SPRINGS.release;
				spring.target = 0;
			}
			animate(step);
		};
		element.addEventListener('pointerdown', start);
		addEventListener('pointermove', move);
		addEventListener('pointerup', end);
		addEventListener('pointercancel', end);
		return () => {
			element.removeEventListener('pointerdown', start);
			removeEventListener('pointermove', move);
			removeEventListener('pointerup', end);
			removeEventListener('pointercancel', end);
		};
	};
}

/** Follows less and less, and never more than 10 pixels. */
const soft = (distance: number) => 10 * Math.tanh(distance / 80);
