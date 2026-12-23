/** How dark the lab's pictures get. The app's own are in `src/lib/design/theme.ts`. */
export const SHADES = {
	banner: [
		[0.3, 0],
		[1, 0.85]
	],
	title: [
		[0, 0.2],
		[0.45, 0.5],
		[1, 0.94]
	],
	poster: [
		[0.4, 0],
		[0.7, 0.7],
		[1, 1]
	]
} as const satisfies Record<string, readonly (readonly [at: number, dark: number])[]>;
