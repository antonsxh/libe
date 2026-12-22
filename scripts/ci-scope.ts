/**
 * Which of CI's slow jobs a run needs, from the files it changes (`ci.yml`, job `changes`).
 * Typecheck, lint, unit tests, the build (`verify`) and the order checks (`orders`) always run.
 *
 * Every changed file is matched against RULES (first match wins) and adds the jobs it can
 * affect. A file no rule knows runs everything — a new kind of file costs CI time, never a
 * missed test. When a job starts reading a new path, add it here (and to the tests).
 *
 * Pushes to main are scoped too, but only on top of a parent whose own push run passed
 * (`mainScope`). Releases trust a passed push run as "every check passed" (`checksDecision` in
 * release.ts): a scoped run on a verified parent keeps that true, because whatever the commit
 * didn't touch was already checked. Any other parent (failed, still running, none: e.g. one of
 * several commits pushed at once) runs everything. Dispatches always run everything (`--all`).
 *
 *   git diff --name-only --no-renames HEAD^1 HEAD | bun scripts/ci-scope.ts              # PR
 *   git diff --name-only --no-renames HEAD^1 HEAD | bun scripts/ci-scope.ts --parent SHA # main
 *   bun scripts/ci-scope.ts --all                                                       # else
 *
 * `--parent` asks GitHub (`gh`, GH_TOKEN, GITHUB_REPOSITORY) for the parent's `ci.yml` push runs.
 * Prints `e2e=true|false`, `tauri=…`, `nix=…`, `docker=…` lines for `$GITHUB_OUTPUT`; with
 * `$GITHUB_STEP_SUMMARY` set it also writes which file triggered which job.
 */
import { ciState, type CiRun, type CiState } from './release.ts';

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
	{ match: exact('scripts/e2e.ts'), jobs: ['e2e'] },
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
			under('docs', 'assets', '.github', '.vscode', 'scripts/orders')(p) ||
			exact(
				'scripts/release.ts',
				'scripts/conventions.ts',
				'scripts/db-generate.ts',
				'scripts/migration-checksums.ts',
				'scripts/contrast.ts',
				'scripts/icons.ts',
				'scripts/screenshots.ts',
				'scripts/dev-db.sh',
				// Runs `check`, in `verify`.
				'scripts/parallel.ts',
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

/**
 * The scope of a push to main: the changed files' jobs when the parent commit's push run
 * passed, everything otherwise (see the header).
 */
export function mainScope(
	parent: CiState,
	paths: readonly string[]
): { scope: Scope; why: Partial<Record<Job, string>> } {
	if (parent !== 'passed' || !paths.length) return { scope: allScope(), why: {} };
	return ciScope(paths);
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

/** `ci.yml` push runs of one commit (the same query as release.ts' gate). */
function pushRuns(sha: string): CiRun[] {
	const repo = process.env.GITHUB_REPOSITORY;
	if (!repo) throw new Error('GITHUB_REPOSITORY is not set');
	const res = Bun.spawnSync([
		'gh',
		'api',
		`repos/${repo}/actions/workflows/ci.yml/runs?head_sha=${sha}&event=push&per_page=20`,
		'--jq',
		'[.workflow_runs[] | {status, conclusion}]'
	]);
	if (res.exitCode !== 0) throw new Error(`gh api failed: ${res.stderr.toString()}`);
	return JSON.parse(res.stdout.toString() || '[]');
}

if (import.meta.main) {
	const { appendFileSync } = await import('node:fs');
	const summaryFile = process.env.GITHUB_STEP_SUMMARY;
	const report = (text: string) => {
		if (summaryFile) appendFileSync(summaryFile, text);
		console.error(text);
	};
	if (process.argv.includes('--all')) {
		process.stdout.write(outputLines(allScope()));
		report('### CI scope\n\nA dispatch: every job runs.\n');
	} else {
		const paths = (await Bun.stdin.text())
			.split('\n')
			.map((p) => p.trim())
			.filter(Boolean);
		const parentAt = process.argv.indexOf('--parent');
		const parentSha = parentAt > 0 ? process.argv[parentAt + 1] : undefined;
		let parent: CiState = 'passed';
		if (parentSha) {
			try {
				parent = ciState(pushRuns(parentSha));
			} catch (err) {
				console.error(err);
				parent = 'none';
			}
		}
		// An empty diff means something went wrong (or a no-op change): play it safe.
		const { scope, why } = mainScope(parent, paths);
		process.stdout.write(outputLines(scope));
		if (parent !== 'passed')
			report(
				`### CI scope\n\nThe parent commit ${parentSha} has no passed push run (${parent}): every job runs.\n`
			);
		else if (!paths.length) report('### CI scope\n\nNo changed files: every job runs.\n');
		else report(summary(paths, scope, why));
	}
}
