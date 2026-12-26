import { tick } from 'svelte';
import { SPRINGS } from '../design/theme.ts';
import type DropletView from '../glass/Droplet.svelte';
import { Spring, animate, reducedMotion } from '../glass/spring.ts';

/**
 * Moves the droplet from the last chosen place to the new one. At rest the place itself is
 * lit by CSS, so a page from the server is right before any script, and nothing is drawn.
 */
export class Slide {
	moving = $state(false);
	view = $state<DropletView>();
	#at = new Spring(0, SPRINGS.droplet);
	#wide = new Spring(0, SPRINGS.droplet);
	#box: HTMLElement | undefined;
	#item: HTMLElement | undefined;

	/** Call with the box and the chosen element in it, or with none. */
	to(box: HTMLElement | undefined, item: HTMLElement | undefined): void {
		const before = this.#item;
		this.#box = box;
		this.#item = item;
		if (!box || !item || before === item) return;
		if (!before?.isConnected || reducedMotion()) {
			this.moving = false;
			return;
		}
		if (!this.moving) {
			this.#at.jump(middle(before));
			this.#wide.jump(before.offsetWidth);
		}
		this.moving = true;
		void tick().then(() => animate(this.#step));
	}

	#step = (seconds: number): boolean => {
		const [box, item] = [this.#box, this.#item];
		if (!box || !item || !this.moving) return false;
		this.#at.target = middle(item);
		this.#wide.target = item.offsetWidth;
		const going = [this.#at.step(seconds, 0.05), this.#wide.step(seconds, 0.05)].some(Boolean);
		const edge = item.offsetTop;
		const dropping = this.view?.draw(
			seconds,
			this.#at.value,
			item.offsetTop + item.offsetHeight / 2,
			this.#at.velocity,
			this.#wide.value,
			item.offsetHeight,
			[edge, box.offsetWidth - edge]
		);
		if (going || dropping) return true;
		this.moving = false;
		return false;
	};
}

const middle = (item: HTMLElement) => item.offsetLeft + item.offsetWidth / 2;
