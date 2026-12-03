import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Guards for two navigation bugs that only show up in a running browser. */

const SRC = join(import.meta.dir, '..');

function svelteFiles(dir: string): string[] {
	return readdirSync(dir, { recursive: true, encoding: 'utf8' })
		.filter((f) => f.endsWith('.svelte'))
		.map((f) => join(dir, f));
}

describe('route conventions', () => {
	test('every page and error page sets its own <title>', () => {
		// Svelte assigns `document.title` and never restores it when a page unmounts, so a page
		// without its own title kept the previous page's (e.g. "Something went wrong · libe").
		const missing = svelteFiles(join(SRC, 'routes'))
			.filter((f) => /\+(page|error)\.svelte$/.test(f))
			.filter(
				(f) => !/<svelte:head>[\s\S]*<title>[\s\S]*<\/svelte:head>/.test(readFileSync(f, 'utf8'))
			)
			.map((f) => relative(SRC, f));
		expect(missing).toEqual([]);
	});

	test('no form posts to a pathless action URL', () => {
		// `action="?/name"` resolves against the document URL at submit time; after a history
		// Back that is already the next route (405). Use `formAction(name)` instead.
		const bare = svelteFiles(SRC)
			.filter((f) => /action=(?:["']\?\/|\{[^}]*['"`]\?\/)/i.test(readFileSync(f, 'utf8')))
			.map((f) => relative(SRC, f));
		expect(bare).toEqual([]);
	});
});
