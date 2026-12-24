import { defineConfig, devices } from '@playwright/test';

const server = (port: number, env: Record<string, string> = {}) => ({
	command: 'node server/index.ts',
	url: `http://localhost:${port}/health/live`,
	env: { PORT: String(port), HOST: '127.0.0.1', SPILLED_FIXTURES: '1', ...env },
	reuseExistingServer: false
});

/** Runs against the real build: `npm run build` first. */
export default defineConfig({
	testDir: 'tests/browser',
	testMatch: '**/*.spec.ts',
	outputDir: 'test-results',
	// Every test resets the one world the fixture server keeps.
	workers: 1,
	timeout: 120_000,
	expect: { timeout: 15_000 },
	forbidOnly: Boolean(process.env.CI),
	reporter: [['list']],
	use: { baseURL: 'http://localhost:4311' },
	webServer: [
		server(4311),
		server(4312, { SPILLED_FIXTURE_MODE: 'private' }),
		server(4313, { SPILLED_FIXTURE_FRESH: '1' })
	],
	projects: [
		// Chrome itself: Playwright's Chromium has no H.264 or AAC.
		{ name: 'desktop', testIgnore: 'dock.spec.ts', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
		{
			name: 'phone',
			testMatch: ['dock.spec.ts', 'pages.spec.ts', 'player.spec.ts', 'glass.spec.ts', 'settings.spec.ts', 'search.spec.ts'],
			use: { ...devices['Pixel 7'], channel: 'chrome' }
		},
		{
			name: 'iphone',
			testMatch: ['pages.spec.ts', 'account.spec.ts', 'glass.spec.ts', 'settings.spec.ts', 'search.spec.ts'],
			use: devices['iPhone 15']
		}
	]
});
