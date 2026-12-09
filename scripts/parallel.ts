/**
 * Runs commands side by side (Bun Shell, so on Windows too) and prints each one's output in
 * one piece once it is done, in the given order. Exit code 1 when any of them failed.
 *
 *   bun scripts/parallel.ts "svelte-check --fail-on-warnings" "tsc -p e2e"
 */
import { $ } from 'bun';

const commands = process.argv.slice(2);
const results = await Promise.all(
	commands.map(async (cmd) => {
		const t0 = Date.now();
		const r = await $`${{ raw: cmd }}`.nothrow().quiet();
		return {
			cmd,
			code: r.exitCode,
			out: r.stdout.toString() + r.stderr.toString(),
			ms: Date.now() - t0
		};
	})
);
for (const r of results) {
	console.log(
		`$ ${r.cmd}  (${(r.ms / 1000).toFixed(1)} s${r.code === 0 ? '' : `, exit ${r.code}`})`
	);
	if (r.out.trim()) console.log(r.out.trimEnd());
}
process.exit(results.some((r) => r.code !== 0) ? 1 : 0);
