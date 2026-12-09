/** Repository invariants that span files (conventions.ts checks single files). */
import { describe, expect, test } from 'bun:test';
import { $, Glob } from 'bun';
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { currentChecksums, pinnedChecksums } from './migration-checksums.ts';

const ROOT = join(import.meta.dir, '..');
const read = (path: string) => Bun.file(join(ROOT, path)).text();
const list = async (pattern: string) =>
	(
		await Array.fromAsync(new Glob(pattern).scan({ cwd: ROOT, dot: true, onlyFiles: false }))
	).filter((p) => !/(^|\/)(node_modules|target|build|\.svelte-kit|\.output|\.git)\//.test(p));

describe('database migrations', () => {
	test('committed migrations are never edited, renamed or deleted', () => {
		expect(
			currentChecksums(),
			'Never edit a committed migration: change schema.ts and run `bun run db:generate --name …` (it pins the new file).'
		).toEqual(pinnedChecksums());
	});

	test('schema.ts has no change without a migration', async () => {
		const tmp = 'node_modules/.cache/schema-drift';
		rmSync(join(ROOT, tmp), { recursive: true, force: true });
		mkdirSync(join(ROOT, tmp), { recursive: true });
		cpSync(join(ROOT, 'drizzle'), join(ROOT, tmp), { recursive: true });
		const before = readdirSync(join(ROOT, tmp)).length;
		const out =
			await $`node_modules/.bin/drizzle-kit generate --dialect=postgresql --schema=./src/lib/server/db/schema.ts --out=${tmp} < /dev/null`
				.cwd(ROOT)
				.nothrow()
				.text();
		const after = readdirSync(join(ROOT, tmp)).length;
		rmSync(join(ROOT, tmp), { recursive: true, force: true });
		const hint = 'schema.ts changed: run `bun run db:generate --name <short_name>` and commit it.';
		expect(out, hint).toContain('No schema changes');
		expect(after, hint).toBe(before);
	}, 30_000);
});

describe('pipeline', () => {
	test('every third-party action is pinned to a commit', async () => {
		const loose: string[] = [];
		for (const file of await list('.github/**/*.{yml,yaml}'))
			for (const [, ref] of (await read(file)).matchAll(/^\s*(?:- )?uses:\s*(\S+)/gm))
				if (!ref!.startsWith('./') && !/@[0-9a-f]{40}$/.test(ref!)) loose.push(`${file}: ${ref}`);
		expect(loose, 'Pin actions by SHA with a `# vX.Y.Z` comment.').toEqual([]);
	});

	test('the Docker image runs the Bun minor that package.json pins', async () => {
		const pinned = JSON.parse(await read('package.json')).packageManager.split('@')[1];
		const image = (await read('Dockerfile')).match(/^ARG BUN_VERSION=(\S+)/m)?.[1];
		expect(image, 'Bump packageManager and the Dockerfile’s BUN_VERSION together.').toBe(
			pinned.split('.').slice(0, 2).join('.')
		);
	});

	test('the server’s pages may call exactly these desktop commands', async () => {
		const lib = await read('src-tauri/src/lib.rs');
		const granted = lib.match(/const SERVER_COMMANDS[^=]*=\s*\[([^\]]*)\]/)![1]!;
		const names = [...granted.matchAll(/"allow-([\w-]+)"/g)].map((m) => m[1]!.replaceAll('-', '_'));
		// Remote pages get IPC: widening this list is a security decision, made here too.
		expect(names.sort()).toEqual([
			'app_quit',
			'app_reconnect',
			'app_unpair',
			'update_check',
			'update_install',
			'update_set_track',
			'update_state'
		]);
		const declared = await read('src-tauri/build.rs');
		for (const name of names) expect(declared).toContain(`"${name}"`);
	});
});

describe('dependencies', () => {
	test('no UI kit, CSS framework or chart library', async () => {
		const pkg = JSON.parse(await read('package.json'));
		const banned =
			/tailwind|daisyui|flowbite|shadcn|bits-ui|melt-ui|skeletonlabs|chart\.js|echarts|^d3/;
		expect(
			Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((d) => banned.test(d)),
			'Style with the tokens and scoped <style>; charts are plain divs/SVG.'
		).toEqual([]);
	});
});

describe('desktop updates', () => {
	test('the updater public key never changes', async () => {
		const conf = JSON.parse(await read('src-tauri/tauri.conf.json'));
		expect(
			new Bun.CryptoHasher('sha256').update(conf.plugins.updater.pubkey).digest('hex'),
			'Installed apps only accept updates signed with the key they shipped with: a new key needs a migration plan.'
		).toBe('a844b8922cbed7637ddf16978a98639752fb54664b0669d05d9c98507fbb2484');
	});
});

describe('agent context', () => {
	/** Bytes of AGENTS.md, which every agent session loads. Only lower it. */
	const BUDGET = 4000;

	test('AGENTS.md stays within its budget', async () => {
		expect(
			Buffer.byteLength(await read('AGENTS.md')),
			'Enforce it in code (scripts/conventions.ts, a type, a test) or let the code say it.'
		).toBeLessThanOrEqual(BUDGET);
		expect(lstatSync(join(ROOT, 'CLAUDE.md')).isSymbolicLink()).toBe(true);
	});

	test('there are no other instruction files', async () => {
		const extra = await list(
			'**/{AGENTS.md,CLAUDE.md,SKILL.md,.cursorrules,copilot-instructions.md,*.mdc}'
		);
		expect(extra.sort()).toEqual(['AGENTS.md', 'CLAUDE.md']);
	});

	test('relative links in markdown point at files that exist', async () => {
		const broken: string[] = [];
		for (const file of await list('**/*.{md,yml}'))
			for (const [, target] of (await read(file)).matchAll(
				/(?:\]\(|(?:href|src|srcset)=")([^)"#\s]+)/g
			)) {
				if (/^([a-z]+:|\$|\{)/i.test(target!) || !file.endsWith('.md')) continue;
				if (!existsSync(resolve(ROOT, dirname(file), target!))) broken.push(`${file} → ${target}`);
			}
		expect(broken).toEqual([]);
	});
});
