/**
 * Committed migrations are history: a database that already ran one never runs it again, so an
 * edit silently splits installs apart. `drizzle/checksums.json` pins each file;
 * `bun run db:generate` adds new ones and never rewrites a pinned hash.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dir, '..', 'drizzle');
export const CHECKSUMS = join(DIR, 'checksums.json');

export function currentChecksums(): Record<string, string> {
	return Object.fromEntries(
		readdirSync(DIR)
			.filter((f) => f.endsWith('.sql'))
			.sort()
			.map((f) => [
				f,
				createHash('sha256')
					.update(readFileSync(join(DIR, f)))
					.digest('hex')
			])
	);
}

export function pinnedChecksums(): Record<string, string> {
	return JSON.parse(readFileSync(CHECKSUMS, 'utf8'));
}

if (import.meta.main) {
	let pinned: Record<string, string> = {};
	try {
		pinned = pinnedChecksums();
	} catch {
		// first run
	}
	const merged = { ...currentChecksums(), ...pinned };
	writeFileSync(CHECKSUMS, JSON.stringify(merged, null, '\t') + '\n');
}
