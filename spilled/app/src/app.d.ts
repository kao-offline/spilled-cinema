declare global {
	namespace App {}
	/** Whether this build has the lab pages. Set in `vite.config.ts`. */
	const __LAB__: boolean;
}

export {};
