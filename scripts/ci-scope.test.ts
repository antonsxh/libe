import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { allScope, ciScope, mainScope, outputLines, ruleFor, type Scope } from './ci-scope.ts';

const scope = (...paths: string[]) => ciScope(paths).scope;
const only = (...jobs: (keyof Scope)[]): Scope => ({
	e2e: jobs.includes('e2e'),
	tauri: jobs.includes('tauri'),
	nix: jobs.includes('nix'),
	docker: jobs.includes('docker')
});

describe('ciScope', () => {
	test('web app sources run the e2e suites and the image', () => {
		for (const p of [
			'src/routes/(app)/+page.svelte',
			'src/lib/dates.ts',
			'src/service-worker/index.ts',
			'static/manifest.webmanifest',
			'drizzle/0011_x.sql',
			'drizzle/meta/_journal.json',
			'vite.config.ts',
			'tsconfig.json'
		])
			expect(scope(p)).toEqual(only('e2e', 'tauri', 'docker'));
	});

	test('unit tests and docs need none of the slow jobs', () => {
		expect(scope('src/lib/dates.test.ts', 'scripts/release.test.ts')).toEqual(only());
		expect(scope('README.md', 'docs/TAURI.md', 'CLAUDE.md', 'src-tauri/README.md')).toEqual(only());
		expect(
			scope('compose.caddy.yaml', 'Caddyfile', 'assets/icon.svg', '.github/ISSUE_TEMPLATE/x.yml')
		).toEqual(only());
		expect(scope('.github/workflows/release.yml', 'scripts/release.ts')).toEqual(only());
	});

	test('the compose files and the upgrade smoke script run the docker job', () => {
		expect(scope('compose.yaml')).toEqual(only('docker'));
		expect(scope('compose.backup.yaml')).toEqual(only('docker'));
		expect(scope('scripts/ci/upgrade-smoke.sh')).toEqual(only('docker'));
	});

	test('e2e files run their suite', () => {
		expect(scope('e2e/specs/home.spec.ts')).toEqual(only('e2e'));
		expect(scope('e2e/playwright.config.ts')).toEqual(only('e2e'));
		expect(scope('scripts/e2e.ts')).toEqual(only('e2e'));
		expect(scope('e2e/tauri/tauri.spec.ts')).toEqual(only('tauri'));
		expect(scope('e2e/support/db.ts')).toEqual(only('e2e', 'tauri'));
		expect(scope('scripts/seed.ts')).toEqual(only('e2e', 'tauri'));
	});

	test('desktop client and Nix', () => {
		expect(scope('src-tauri/src/lib.rs')).toEqual(only('tauri', 'nix'));
		expect(scope('flake.lock')).toEqual(only('nix'));
		expect(scope('nix/libe-desktop.nix')).toEqual(only('nix'));
	});

	test('Docker inputs run the image build only', () => {
		expect(scope('Dockerfile', '.dockerignore', 'scripts/migrate.ts')).toEqual(only('docker'));
		expect(scope('.github/workflows/docker.yml')).toEqual(only('docker'));
	});

	test('dependencies and the CI wiring run everything', () => {
		for (const p of [
			'package.json',
			'bun.lock',
			'.npmrc',
			'.github/workflows/ci.yml',
			'.github/workflows/checks.yml',
			'scripts/ci-scope.ts'
		])
			expect(scope(p)).toEqual(allScope());
	});

	test('an unknown file runs everything and says why', () => {
		const { scope, why } = ciScope(['README.md', 'svelte.config.js']);
		expect(scope).toEqual(allScope());
		expect(why.e2e).toBe('svelte.config.js (unknown file)');
		expect(ruleFor('svelte.config.js')).toBeUndefined();
	});

	test('the jobs of several files add up; the first file is the reason', () => {
		const { scope, why } = ciScope(['docs/x.md', 'e2e/specs/a.spec.ts', 'src-tauri/build.rs']);
		expect(scope).toEqual(only('e2e', 'tauri', 'nix'));
		expect(why).toEqual({
			e2e: 'e2e/specs/a.spec.ts',
			tauri: 'src-tauri/build.rs',
			nix: 'src-tauri/build.rs'
		});
	});

	test('every tracked file is known to a rule', () => {
		const files = spawnSync('git', ['ls-files'], { encoding: 'utf8' }).stdout.split('\n');
		expect(files.filter((f) => f && !ruleFor(f))).toEqual([]);
	});
});

describe('mainScope', () => {
	test('a push on top of a passed run checks only what it changed', () => {
		expect(mainScope('passed', ['docs/x.md']).scope).toEqual(only());
		expect(mainScope('passed', ['src/app.html']).scope).toEqual(only('e2e', 'tauri', 'docker'));
	});

	test('any other parent runs everything, so a passed run on main still means every check', () => {
		for (const parent of ['failed', 'running', 'none'] as const)
			expect(mainScope(parent, ['docs/x.md']).scope).toEqual(allScope());
		expect(mainScope('passed', []).scope).toEqual(allScope());
	});
});

describe('CLI', () => {
	const run = (args: string[], input = '') =>
		spawnSync('bun', ['scripts/ci-scope.ts', ...args], {
			input,
			encoding: 'utf8',
			env: { ...process.env, GITHUB_STEP_SUMMARY: '' }
		}).stdout;

	test('prints GITHUB_OUTPUT lines', () => {
		expect(run([], 'docs/x.md\nDockerfile\n')).toBe(outputLines(only('docker')));
		expect(run(['--all'])).toBe(outputLines(allScope()));
	});

	test('an empty diff runs everything', () => {
		expect(run([], '\n')).toBe(outputLines(allScope()));
	});
});
