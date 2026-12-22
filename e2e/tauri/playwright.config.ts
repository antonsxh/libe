/**
 * Tauri desktop app e2e (`bun run test:tauri`): drives the debug build through tauri-driver +
 * WebKitWebDriver under Xvfb (the script wraps this in `xvfb-run`). No Playwright browsers —
 * Playwright is only the runner. Each spec file starts its own app server on its own database,
 * with its own ports and app binary path, so the files run side by side (`network.spec.ts` is
 * mostly real waiting); the tests of a file stay in order.
 */
import { defineConfig } from '@playwright/test';
import { OUTPUT } from '../support/env.ts';

export default defineConfig({
	testDir: '.',
	testMatch: '*.spec.ts',
	outputDir: `${OUTPUT}/tauri-results`,
	workers: 2,
	retries: 0,
	timeout: 120_000,
	expect: { timeout: 20_000 },
	reporter: [['list']]
});
