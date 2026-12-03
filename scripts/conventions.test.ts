import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { join } from 'node:path';
import { check, RULES } from './conventions.ts';

const ROOT = join(import.meta.dir, '..');

const files = new Map<string, string>();
for (const dir of ['src', 'e2e', 'scripts'])
	for await (const rel of new Glob('**/*.{ts,js,svelte,css}').scan(join(ROOT, dir))) {
		if (rel.startsWith('.output/')) continue;
		files.set(`${dir}/${rel}`, await Bun.file(join(ROOT, dir, rel)).text());
	}

describe('conventions', () => {
	for (const rule of RULES) {
		test(rule.id, () => {
			expect(check(rule, rule.bad.path, rule.bad.source), 'the bad sample').not.toEqual([]);
			expect(check(rule, rule.good.path, rule.good.source), 'the good sample').toEqual([]);

			const hits = [...files].flatMap(([path, source]) => check(rule, path, source));
			expect(hits, rule.fix).toEqual([]);

			for (const path of Object.keys(rule.exempt ?? {}))
				expect(files.has(path), `stale exemption ${path}`).toBe(true);
		});
	}
});
