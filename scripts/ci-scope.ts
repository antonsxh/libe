/**
 * Which of CI's slow jobs a pull request needs, from the files it changes (`ci.yml`, job
 * `changes`). Typecheck, lint, unit tests and the build (`verify`) always run; pushes to main,
 * dispatches and releases always run everything (`--all`): the release gate trusts main's CI.
 *
 * Every changed file is matched against RULES (first match wins) and adds the jobs it can
 * affect. A file no rule knows runs everything — a new kind of file costs CI time, never a
 * missed test. When a job starts reading a new path, add it here (and to the tests).
 *
 *   git diff --name-only --no-renames HEAD^1 HEAD | bun scripts/ci-scope.ts   # PR
 *   bun scripts/ci-scope.ts --all                                            # everything else
 *
 * Prints `e2e=true|false`, `tauri=…`, `nix=…`, `docker=…` lines for `$GITHUB_OUTPUT`; with
 * `$GITHUB_STEP_SUMMARY` set it also writes which file triggered which job.
 */

export const JOBS = ['e2e', 'tauri', 'nix', 'docker'] as const;
export type Job = (typeof JOBS)[number];
export type Scope = Record<Job, boolean>;

type Rule = { match: (path: string) => boolean; jobs: readonly Job[] | 'all' };

const exact =
	(...paths: string[]) =>
	(p: string) =>
		paths.includes(p);
const under =
	(...dirs: string[]) =>
	(p: string) =>
		dirs.some((d) => p.startsWith(`${d}/`));
const test = (re: RegExp) => (p: string) => re.test(p);

/** What the web app's server and pages are built and seeded from (the e2e suites run it). */
const WEB_APP: readonly Job[] = ['e2e', 'tauri', 'docker'];

export const RULES: readonly Rule[] = [
	// Dependencies, install settings and the CI wiring itself: everything.
	{
		match: exact(
			'package.json',
			'bun.lock',
			'.npmrc',
			'.github/workflows/ci.yml',
			'.github/workflows/checks.yml',
			'scripts/ci-scope.ts'
		),
		jobs: 'all'
	},
	// Unit tests run in `verify` only (src/lib/server/push-crypto.test.ts imports e2e helpers,
	// not the other way round).
	{ match: test(/\.test\.ts$/), jobs: [] },
	// Documentation, wherever it lives; no build reads it.
	{ match: test(/\.md$/), jobs: [] },
	// The website (site/) is its own Astro project: no job runs it; `verify` runs its tests.
	{ match: under('site'), jobs: [] },
	{ match: under('src', 'static', 'drizzle'), jobs: WEB_APP },
	{ match: exact('vite.config.ts', 'tsconfig.json'), jobs: WEB_APP },
	// e2e/support/db-reset.ts seeds every e2e database; the image runs migrate.ts on start.
	{ match: exact('scripts/seed.ts'), jobs: ['e2e', 'tauri'] },
	{ match: exact('scripts/migrate.ts'), jobs: ['docker'] },
	{ match: under('e2e/tauri'), jobs: ['tauri'] },
	{ match: under('e2e/support'), jobs: ['e2e', 'tauri'] },
	{ match: under('e2e'), jobs: ['e2e'] },
	// nix/source.nix builds the package from src-tauri/; the flake caches it by that source.
	{ match: under('src-tauri'), jobs: ['tauri', 'nix'] },
	{ match: (p) => under('nix')(p) || exact('flake.nix', 'flake.lock')(p), jobs: ['nix'] },
	// compose.yaml + compose.backup.yaml and the script are what the upgrade/backup smoke runs.
	{
		match: exact(
			'Dockerfile',
			'.dockerignore',
			'.github/workflows/docker.yml',
			'compose.yaml',
			'compose.backup.yaml',
			'scripts/ci/upgrade-smoke.sh'
		),
		jobs: ['docker']
	},
	// Read by none of the four jobs (formatting/typecheck run in `verify`); this covers
	// .github/dependabot.yml, which only GitHub itself reads.
	{
		match: (p) =>
			under('docs', 'assets', '.github', '.vscode')(p) ||
			exact(
				'scripts/release.ts',
				'scripts/conventions.ts',
				'scripts/db-generate.ts',
				'scripts/migration-checksums.ts',
				'scripts/contrast.ts',
				'scripts/icons.ts',
				'scripts/screenshots.ts',
				'scripts/dev-db.sh',
				'compose.caddy.yaml',
				'Caddyfile',
				'drizzle.config.ts',
				'prettier.config.js',
				'.prettierignore',
				'.gitignore',
				'.env.example'
			)(p),
		jobs: []
	}
];

export function ruleFor(path: string): Rule | undefined {
	return RULES.find((r) => r.match(path));
}

/** The jobs a set of changed files needs, and for each job the first file that needed it. */
export function ciScope(paths: readonly string[]): {
	scope: Scope;
	why: Partial<Record<Job, string>>;
} {
	const scope = Object.fromEntries(JOBS.map((j) => [j, false])) as Scope;
	const why: Partial<Record<Job, string>> = {};
	for (const path of paths) {
		const rule = ruleFor(path);
		const jobs = !rule || rule.jobs === 'all' ? JOBS : rule.jobs;
		for (const job of jobs) {
			if (scope[job]) continue;
			scope[job] = true;
			why[job] = rule ? path : `${path} (unknown file)`;
		}
	}
	return { scope, why };
}

export function allScope(): Scope {
	return Object.fromEntries(JOBS.map((j) => [j, true])) as Scope;
}

export function outputLines(scope: Scope): string {
	return JOBS.map((j) => `${j}=${scope[j]}\n`).join('');
}

export function summary(paths: readonly string[], scope: Scope, why: Partial<Record<Job, string>>) {
	const rows = JOBS.map((j) => `| ${j} | ${scope[j] ? `runs (\`${why[j]}\`)` : 'skipped'} |`);
	return [
		`### CI scope (${paths.length} changed file${paths.length === 1 ? '' : 's'})`,
		'',
		'| Job | |',
		'| --- | --- |',
		...rows,
		''
	].join('\n');
}

if (import.meta.main) {
	const { appendFileSync } = await import('node:fs');
	const summaryFile = process.env.GITHUB_STEP_SUMMARY;
	if (process.argv.includes('--all')) {
		process.stdout.write(outputLines(allScope()));
		if (summaryFile)
			appendFileSync(summaryFile, '### CI scope\n\nNot a pull request: every job runs.\n');
	} else {
		const paths = (await Bun.stdin.text())
			.split('\n')
			.map((p) => p.trim())
			.filter(Boolean);
		// An empty diff means something went wrong (or a no-op PR): play it safe.
		const { scope, why } = paths.length ? ciScope(paths) : { scope: allScope(), why: {} };
		process.stdout.write(outputLines(scope));
		if (summaryFile) appendFileSync(summaryFile, summary(paths, scope, why));
		console.error(paths.length ? summary(paths, scope, why) : 'No changed files: every job runs.');
	}
}
