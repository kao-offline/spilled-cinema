<script lang="ts">
	import { Droplet } from './droplet.ts';
	import { quality } from './quality.svelte.ts';

	/** How white it is. The glass around it needs the same number. */
	let { highlight }: { highlight: number } = $props();
	const id = $props.id();
	const droplet = new Droplet();
	let body = $state<SVGRectElement>();
	let drops = $state<SVGCircleElement[]>([]);

	/** Draws one frame: the middle, the speed, the size at rest and the ends. Returns whether it still moves. */
	export function draw(seconds: number, x: number, y: number, speed: number, width: number, height: number, walls: [number, number]) {
		const { moving, shape } = droplet.step(seconds, x, speed, width, height, walls);
		const set = (element: Element | undefined, values: Record<string, number>) => {
			for (const [name, value] of Object.entries(values)) element?.setAttribute(name, value.toFixed(2));
		};
		set(body, {
			x: shape.x - shape.width / 2,
			y: y - shape.height / 2,
			width: shape.width,
			height: shape.height,
			rx: shape.height / 2
		});
		drops.forEach((drop, n) => set(drop, { cx: shape.drops[n]?.x ?? x, cy: y, r: shape.drops[n]?.radius ?? 0 }));
		return moving;
	}
</script>

<!-- Blurred and then sharpened again, so that drops close to each other run together. -->
<svg aria-hidden="true" style:--highlight={highlight}>
	<filter id={`goo-${id}`} x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">
		<feGaussianBlur stdDeviation="5" />
		<feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7" result="goo" />
		<feComposite in="SourceGraphic" in2="goo" operator="atop" />
	</filter>
	<g filter={quality.level === 'solid' ? undefined : `url(#goo-${id})`}>
		<rect bind:this={body} />
		{#each { length: 3 }, n}<circle bind:this={drops[n]} />{/each}
	</g>
</svg>

<style>
	svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		overflow: visible;
		pointer-events: none;
		/* On the whole, so that overlapping drops don't show. */
		opacity: var(--highlight);
	}
	rect,
	circle {
		fill: var(--text);
	}
</style>
