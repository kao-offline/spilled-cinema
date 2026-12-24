import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const THEME = new URL('./src/lib/design/theme.ts', import.meta.url);
/** Puts the values of `theme.ts` into `theme.css`, again after each change while developing. */
const theme = (): Plugin => ({
	name: 'spilled-theme',
	enforce: 'pre',
	async transform(code, id) {
		if (!id.split('?')[0]!.endsWith('/lib/design/theme.css')) return;
		this.addWatchFile(THEME.pathname.replace(/^\/(\w:)/, '$1'));
		const [values, { themeCss }] = await Promise.all([
			import(`${THEME.href}?at=${Date.now()}`),
			import('./src/lib/design/css.ts')
		]);
		return { code: code.replace('@theme;', themeCss(values)), map: null };
	}
});

const CORE =
	/[\\/]src[\\/]lib[\\/](api|auth|design|glass|remote|ui|vault|\w+\.ts|\w+\.svelte\.ts)|[\\/]node_modules[\\/](svelte|@sveltejs)[\\/]/;

/** Most screens have some of these, Home has none. */
const LISTS =
	/[\\/]src[\\/]lib[\\/]ui[\\/](Choice|Field|Form|List|ListItem|MediaItem|Meter|Options|Panel|PictureChoice|Section|Shelf|Switch)\.svelte/;

/** Home only needs these once someone opens a menu, downloads something or signs in with a passkey. */
const LATER = /[\\/]src[\\/]lib[\\/](ui[\\/](Menu|MoreMenu|Sheet)\.svelte|auth[\\/]passkey\.ts|downloads\.svelte\.ts|remote[\\/]\w+)/;

export default defineConfig(({ command }) => ({
	// The glass lab is for development. `SPILLED_LAB=1` puts it into a build, to measure it.
	define: { __LAB__: JSON.stringify(command === 'serve' || process.env.SPILLED_LAB === '1') },
	plugins: [
		theme(),
		sveltekit({
			adapter: adapter({ precompress: true }),
			compilerOptions: { runes: true },
			// Stylesheets travel in the page instead of holding up the first paint.
			inlineStyleThreshold: 30_000,
			// The offline shell stands in for any address, so its links must not depend on one.
			paths: { relative: false }
		})
	],
	server: { port: 5173 },
	build: { target: 'es2022' },
	environments: {
		client: {
			build: {
				rolldownOptions: {
					output: {
						codeSplitting: {
							groups: [
								// SvelteKit fills this in before anything else may run, and loads the rest with
								// Vite's helper. If either shares a file with other code, the app never learns
								// its own version and reloads for ever.
								{ name: 'payload', test: /[\\/]runtime[\\/]client[\\/]payload\.js|vite[\\/]preload-helper/, priority: 1 },
								// What nearly every screen uses comes as one file instead of thirty tiny ones.
								{ name: 'core', test: (id: string) => CORE.test(id) && !LISTS.test(id) && !LATER.test(id), minShareCount: 3 }
							]
						}
					}
				}
			}
		}
	},
	test: {
		include: ['tests/unit/**/*.test.ts'],
		environment: 'jsdom',
		// Two seconds of tests are not worth a process per file.
		pool: 'threads',
		maxWorkers: 1,
		isolate: false,
		// Runes in tests need the browser build of Svelte.
		server: { deps: { inline: [/svelte/] } }
	},
	resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined
}));
