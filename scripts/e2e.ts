/**
 * The e2e suite on this machine, in parallel: builds once, splits the chosen Playwright
 * projects into shards (`--shard i/n`, like CI) and runs them side by side. Each shard has its
 * own database (`libe_e2e_p<pid>s<i>`, dropped afterwards), its own free ports and its own
 * output folder (`e2e/.output/shards/<i>`), so shards never share state — nor collide with
 * another checkout's run on the same dev Postgres.
 *
 *   bun scripts/e2e.ts --project=desktop                      # = bun run test:e2e
 *   bun scripts/e2e.ts --shards=1 e2e/specs/plan.spec.ts      # one shard, one file
 *   bun scripts/e2e.ts --no-build -g "overdue" --project=desktop
 *   bun scripts/e2e.ts --no-build --shards=2 --part=1/4        # CI: shards 1 and 2 of 8
 *
 * `--shards=N` (or `E2E_SHARDS=N`; default: a quarter of the CPUs this process may use, at most
 * 4, so the machine stays usable — the shards also run at low priority), `--no-build`,
 * `--part=i/n` (this machine is one of n, each with `--shards` of its own: checks.yml); every
 * other argument goes to `playwright test`. Exit code 1 when any shard failed. A shard's full
 * log is its folder's `run.log`, its HTML report `report/`.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { mkdirSync, readFileSync, rmSync, createWriteStream } from 'node:fs';
import { createServer } from 'node:net';
import postgres from 'postgres';
import { PG_ADMIN_URL, ROOT } from '../e2e/support/env.ts';

const args = process.argv.slice(2);
const flag = (name: string) => args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
const passThrough = args.filter((a) => !/^--(shards|no-build|part)(=|$)/.test(a));

/** CPUs this process may use: the cgroup quota (containers) if lower than the core count. */
export function cpuBudget(cores = availableParallelism(), cpuMax = readCpuMax()): number {
	const m = cpuMax?.match(/^(\d+)\s+(\d+)/);
	return m ? Math.max(1, Math.min(cores, Math.floor(Number(m[1]) / Number(m[2])))) : cores;
}
function readCpuMax(): string | null {
	try {
		return readFileSync('/sys/fs/cgroup/cpu.max', 'utf8');
	} catch {
		return null;
	}
}
/**
 * A shard is a browser, an app server and the test runner: about two CPUs. By default the
 * shards take half the budget (`--shards` for more), not every CPU of a shared machine.
 */
export const defaultShards = (cpus: number) => Math.max(1, Math.min(4, Math.floor(cpus / 4)));

/**
 * The shards this machine runs, and how many there are in all: `perMachine` each on `n`
 * machines, of which this is the `i`th (`--part=i/n`; without it, the only one).
 */
export function shardPlan(perMachine: number, part = '1/1'): { mine: number[]; total: number } {
	const [i, n] = (part.match(/^(\d+)\/(\d+)$/) ?? []).slice(1).map(Number);
	if (!Number.isInteger(perMachine) || perMachine < 1)
		throw new Error('--shards must be a positive integer');
	if (!i || !n || i > n) throw new Error(`--part must be i/n with 1 <= i <= n, not "${part}"`);
	return {
		mine: Array.from({ length: perMachine }, (_, k) => (i - 1) * perMachine + k + 1),
		total: n * perMachine
	};
}

/** At low priority (`nice`, where there is one): other work on the machine goes first. */
function lowPriority(cmd: string, cmdArgs: string[]): [string, string[]] {
	return process.platform === 'win32' ? [cmd, cmdArgs] : ['nice', ['-n', '10', cmd, ...cmdArgs]];
}

function processAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (err) {
		return (err as NodeJS.ErrnoException).code === 'EPERM';
	}
}

/** The database of this process's shard (or worker, `scripts/orders/run.ts`) `n`. */
export const shardDatabase = (n: number) => `libe_e2e_p${process.pid}s${n}`;

/** Shard databases of runs that no longer exist (killed, or Postgres was down at their end). */
export async function dropStaleDatabases(admin: postgres.Sql): Promise<void> {
	const stale = await admin<{ datname: string }[]>`
		select datname from pg_database where datname ~ '^libe_e2e_p[0-9]+s[0-9]+$'`;
	for (const { datname } of stale) {
		const pid = Number(datname.match(/^libe_e2e_p(\d+)s/)![1]);
		if (!processAlive(pid))
			await admin.unsafe(`drop database if exists "${datname}"`).catch(() => {});
	}
}

/** A port nobody listens on right now. */
function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const srv = createServer();
		srv.once('error', reject);
		srv.listen(0, '127.0.0.1', () => {
			const port = (srv.address() as { port: number }).port;
			srv.close(() => resolve(port));
		});
	});
}

function run(cmd: string, cmdArgs: string[], env?: NodeJS.ProcessEnv): ChildProcess {
	return spawn(cmd, cmdArgs, { cwd: ROOT, env: { ...process.env, ...env }, stdio: 'pipe' });
}
const exited = (proc: ChildProcess) =>
	new Promise<number>((resolve) =>
		proc.once('exit', (code, signal) => resolve(signal ? 1 : (code ?? 1)))
	);

async function main(): Promise<number> {
	const shardsArg = flag('shards')?.split('=')[1] ?? process.env.E2E_SHARDS;
	const { mine, total } = shardPlan(
		shardsArg ? Number(shardsArg) : defaultShards(cpuBudget()),
		flag('part')?.split('=')[1]
	);

	const admin = postgres(PG_ADMIN_URL, { max: 1, onnotice: () => {}, connect_timeout: 5 });
	try {
		await admin`select 1`;
	} catch {
		await admin.end();
		console.error(`[e2e] no Postgres at ${PG_ADMIN_URL} — start it with \`bun run db:dev\``);
		return 1;
	}

	if (!flag('no-build')) {
		const t0 = Date.now();
		process.stdout.write('[e2e] building … ');
		const build = run(...lowPriority('bun', ['run', 'build']));
		let log = '';
		build.stdout?.on('data', (d) => (log += d));
		build.stderr?.on('data', (d) => (log += d));
		if ((await exited(build)) !== 0) {
			console.log('failed\n' + log);
			await admin.end();
			return 1;
		}
		console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`);
	}

	await dropStaleDatabases(admin);

	const dbs = mine.map(shardDatabase);
	const procs: ChildProcess[] = [];
	const cleanup = async () => {
		for (const p of procs) if (p.exitCode === null) p.kill('SIGKILL');
		for (const db of dbs) {
			await admin`select pg_terminate_backend(pid) from pg_stat_activity where datname = ${db}`.catch(
				() => {}
			);
			await admin.unsafe(`drop database if exists "${db}"`).catch(() => {});
		}
		await admin.end();
	};
	process.once('SIGINT', () => void cleanup().then(() => process.exit(130)));

	const t0 = Date.now();
	console.log(
		`[e2e] shard ${mine.join(' + ')} of ${total}: ${passThrough.join(' ') || 'every project'}`
	);
	const results = await Promise.all(
		dbs.map(async (db, i) => {
			const n = mine[i]!;
			const out = `${ROOT}e2e/.output/shards/${n}`;
			rmSync(out, { recursive: true, force: true });
			mkdirSync(out, { recursive: true });
			const [port, spare, push, ics, webhook] = await Promise.all(
				Array.from({ length: 5 }, freePort)
			);
			const proc = run(
				...lowPriority('bunx', [
					'playwright',
					'test',
					'-c',
					'e2e/playwright.config.ts',
					`--shard=${n}/${total}`,
					...passThrough
				]),
				{
					E2E_DB: db,
					E2E_OUTPUT: out,
					E2E_PORT: String(port),
					E2E_SPARE_PORT: String(spare),
					E2E_FAKE_PUSH_PORT: String(push),
					E2E_FAKE_ICS_PORT: String(ics),
					E2E_FAKE_WEBHOOK_PORT: String(webhook),
					FORCE_COLOR: '0'
				}
			);
			procs.push(proc);
			const log = createWriteStream(`${out}/run.log`);
			let text = '';
			const onData = (d: Buffer) => {
				const s = String(d);
				log.write(s);
				text += s;
				// Failures as they happen; the rest stays in the log.
				for (const line of s.split('\n')) if (/^\s+✘/.test(line)) console.log(`[${n}]${line}`);
			};
			proc.stdout?.on('data', onData);
			proc.stderr?.on('data', onData);
			const code = await exited(proc);
			log.end();
			return { n, code, text, out };
		})
	);

	let failed = false;
	for (const r of results) {
		// The CI log keeps every test and its time; locally the log file does.
		if (process.env.GITHUB_ACTIONS)
			console.log(`::group::Shard ${r.n}/${total}: every test\n${r.text}\n::endgroup::`);
		const summary = r.text
			.split('\n')
			.filter(
				(l) =>
					/^\s+\d+ (passed|failed|flaky|skipped|did not run)/.test(l) || /No tests found/.test(l)
			)
			.map((l) => l.trim())
			.join(', ');
		console.log(`[e2e] shard ${r.n}: ${summary || `exit ${r.code}`}`);
		if (r.code !== 0) {
			failed = true;
			const i = r.text.search(/^\s+1\) /m);
			if (i >= 0)
				console.log(
					r.text
						.slice(i)
						.replace(/^\s+\d+ (passed|failed|flaky|skipped).*$/gm, '')
						.trimEnd()
				);
			console.log(`[e2e]   log: ${r.out}/run.log`);
		}
	}
	console.log(
		`[e2e] ${failed ? 'FAILED' : 'passed'} in ${((Date.now() - t0) / 1000).toFixed(0)} s`
	);
	await cleanup();
	return failed ? 1 : 0;
}

if (import.meta.main) process.exit(await main());
