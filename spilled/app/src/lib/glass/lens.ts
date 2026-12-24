/** Draws the bent picture inside one piece of glass. */
export interface Lens {
	/** Added to the `backdrop-filter` of the piece. */
	filter?: string;
	/** Called in the same frame in which the piece changes size. `frost` blurs, in pixels. */
	resize(width: number, height: number, radius: number, frost: number): void;
	destroy(): void;
}
