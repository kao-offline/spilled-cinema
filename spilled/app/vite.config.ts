import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

const CORE =
	/[\\/]src[\\/]lib[\\/](api|auth|ui|vault|\w+\.ts|\w+\.svelte\.ts)|[\\/]node_modules[\\/](svelte|@sveltejs)[\\/]/;

export default defineConfig(({ command }) => ({
	// The glass lab is for development. `SPILLED_LAB=1` puts it into a build, to measure it.
	define: { __LAB__: JSON.stringify(command === 'serve' || process.env.SPILLED_LAB === '1') },
	plugins: [
		sveltekit({
			adapter: adapter({ precompress: true }),
			compilerOptions: { runes: true },
			// Small stylesheets travel in the page instead of holding up the first paint.
			inlineStyleThreshold: 5000,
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
								// SvelteKit fills this in before anything else may run. Inside another
								// file the app never learns its own version and reloads for ever.
								{ name: 'payload', test: /[\\/]runtime[\\/]client[\\/]payload\.js/, priority: 1 },
								// What nearly every screen uses comes as one file instead of thirty tiny ones.
								{ name: 'core', test: CORE, minShareCount: 3 }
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
