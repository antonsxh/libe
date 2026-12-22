/**
 * Loads the app's real modules outside Vite, so the checker runs the code that ships and not a
 * copy of it: `$app/*` become small stand-ins, `*.svelte.ts` is compiled (server mode: `$state`
 * is a plain field), the database client is the one the checker steers (`db.ts`).
 *
 * One placed bug (`bugs.ts`) can be patched into its file on the way in. It never touches the
 * disk. A process loads each module once, so every bug gets a process of its own (`run.ts`).
 *
 * Import this first, then the app's modules with `await import(…)`.
 */
import { plugin } from 'bun';
import { join } from 'node:path';
import { compileModule } from 'svelte/compiler';
import { BUGS, patched, type Bug } from './bugs.ts';

export const ROOT = join(import.meta.dir, '../..');

/** The bug this process runs with (`ORDERS_BUG`), if any. */
export const bug: Bug | undefined = BUGS.find((b) => b.id === process.env.ORDERS_BUG);
if (process.env.ORDERS_BUG && !bug) throw new Error(`no bug "${process.env.ORDERS_BUG}"`);

/** What the stand-ins do right now; each world sets what it needs. */
export const env = {
	refreshAll: async (): Promise<void> => {},
	applyAction: async (_result: unknown): Promise<void> => {}
};

const source = async (path: string) => {
	const text = await Bun.file(path).text();
	return bug && path === join(ROOT, bug.file) ? patched(bug, text) : text;
};

const DB_INDEX = join(ROOT, 'src/lib/server/db/index.ts');
const toLoad = new Set([DB_INDEX, ...(bug ? [join(ROOT, bug.file)] : [])]);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

plugin({
	name: 'libe-orders',
	setup(build) {
		const stub = (name: string, exports: Record<string, unknown>) =>
			build.module(name, () => ({ exports, loader: 'object' }));
		stub('$app/env', { building: false, browser: true, dev: false });
		stub('$app/env/private', {
			LIBE_LOG_LEVEL: 'error',
			DATABASE_URL: undefined,
			LIBE_STREAM_HEARTBEAT_TEST_MS: undefined,
			LIBE_SETUP_SECRET: undefined
		});
		stub('$app/forms', { applyAction: (r: unknown) => env.applyAction(r) });
		// Stores are made outside a component here: no context, no effects.
		stub('svelte', {
			getContext: () => undefined,
			setContext: (_: unknown, value: unknown) => value,
			tick: async () => {},
			untrack: (read: () => unknown) => read()
		});
		stub('$app/state', { page: { data: {} } });
		stub('$app/navigation', { refreshAll: () => env.refreshAll() });

		build.onLoad({ filter: /\.svelte\.ts$/ }, async ({ path }) => {
			const js = new Bun.Transpiler({ loader: 'ts', target: 'bun' }).transformSync(
				await source(path)
			);
			const { js: out } = compileModule(js, { generate: 'server', filename: path });
			return { contents: out.code, loader: 'js' };
		});
		const files = [...toLoad].filter((p) => !p.endsWith('.svelte.ts'));
		build.onLoad(
			{ filter: new RegExp(`^(${files.map(escape).join('|')})$`) },
			async ({ path }) => ({
				contents:
					path === DB_INDEX
						? `export { db, closeDb, schema } from ${JSON.stringify(join(import.meta.dir, 'db.ts'))};`
						: await source(path),
				loader: 'ts'
			})
		);
	}
});
