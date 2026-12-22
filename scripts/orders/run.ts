/**
 * Checks libe's rules in every order things can happen (`bun run test:orders`).
 *
 *   bun scripts/orders/run.ts                       # all worlds, then the placed bugs
 *   bun scripts/orders/run.ts --world=taps          # one world (taps, saves: no database)
 *   bun scripts/orders/run.ts --only="stop ∥ stop"  # setups by name, with every trace
 *   bun scripts/orders/run.ts --bug=logged-twice    # what the checker says to one placed bug
 *   bun scripts/orders/run.ts --rules               # the rules as formulas
 *
 * `--workers=N`: default half the CPUs this process may use, at most 6. Each worker has its own
 * database on the dev Postgres (`bun run db:dev`), dropped afterwards.
 *
 * Fails on: a broken rule that isn't in `known.ts`, a known finding that is gone (delete its
 * entry), a placed bug nobody noticed, a rule that nothing has ever broken.
 */
import postgres from 'postgres';
import { cpuBudget, dropStaleDatabases, shardDatabase } from '../e2e.ts';
import { PG_ADMIN_URL, dbUrl } from '../../e2e/support/env.ts';
import { resetDatabase } from '../../e2e/support/db-reset.ts';
import { BUGS } from './bugs.ts';
import { KNOWN } from './known.ts';
import type { Report } from './explore.ts';

type WorldId = 'taps' | 'saves' | 'server';
interface Setup {
	world: WorldId;
	name: string;
}
type Job = Setup & { until?: string };
type Answer = { report: Report } | { error: string };

const arg = (name: string) =>
	process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

/** The rules and setups of all worlds. */
async function worlds() {
	// The app's day and Postgres' day: the same zone as the e2e suite.
	process.env.TZ = 'Europe/Berlin';
	const [taps, saves, server] = await Promise.all([
		import('./taps.ts'),
		import('./saves.ts'),
		import('./server.ts')
	]);
	type Db = Parameters<typeof server.serverWorld>[0];
	const world = <S>(
		id: WorldId,
		setups: readonly S[],
		nameOf: (s: S) => string,
		make: (s: S, db: Db) => Parameters<typeof import('./explore.ts').explore>[0]
	) => setups.map((s) => ({ world: id, name: nameOf(s), make: (db: Db) => make(s, db) }));
	return {
		rules: [...taps.TAPS_RULES, ...saves.SAVES_RULES, ...server.SERVER_RULES],
		setups: [
			...world('server', server.SERVER_SETUPS, server.nameOf, (s, db) => server.serverWorld(db, s)),
			...world('taps', taps.TAPS_SETUPS, taps.nameOf, (s) => taps.tapsWorld(s)),
			...world('saves', saves.SAVES_SETUPS, saves.nameOf, (s) => saves.savesWorld(s))
		]
	};
}

const knownFor = (setup: Setup, rule: string) =>
	KNOWN.filter((k) => k.rule === rule && k.where.test(setup.name));

/* ── Worker ────────────────────────────────────────────────────────────────────────── */

async function work(database: string): Promise<void> {
	const { explore } = await import('./explore.ts');
	const { setups } = await worlds();
	const { openDb } = await import('./db.ts');
	const db = database ? await openDb(dbUrl(database), 2) : (undefined as never);
	const answer = (a: Answer) => process.send!(a);
	process.on('message', async (job: Job) => {
		const setup = setups.find((s) => s.world === job.world && s.name === job.name)!;
		try {
			const until = job.until ? [job.until] : undefined;
			answer({ report: await explore(setup.make(db), { until }) });
		} catch (error) {
			answer({ error: error instanceof Error ? (error.stack ?? error.message) : String(error) });
		}
	});
	// The runner is gone (killed): don't stay behind.
	process.on('disconnect', () => process.exit(0));
	process.send!('ready');
}

/** A process that runs jobs, optionally with a placed bug in the app's code. */
async function worker(database: string, bug?: string) {
	let hear: (message: unknown) => void = () => {};
	const child = Bun.spawn(['nice', '-n', '10', process.execPath, import.meta.path], {
		env: { ...process.env, ORDERS_WORKER: database || 'none', ORDERS_BUG: bug ?? '' },
		stdio: ['ignore', 'inherit', 'inherit'],
		ipc: (message) => hear(message)
	});
	const next = () =>
		new Promise<unknown>((resolve, reject) => {
			hear = resolve;
			void child.exited.then((code) => reject(new Error(`a worker ended with code ${code}`)));
		});
	await next();
	return {
		run: async (job: Job): Promise<Report> => {
			const heard = next();
			child.send(job);
			const answer = (await heard) as Answer;
			if ('error' in answer) throw new Error(`${job.world}, ${job.name}: ${answer.error}`);
			return answer.report;
		},
		end: () => child.kill()
	};
}

/* ── Runner ────────────────────────────────────────────────────────────────────────── */

const color = (code: number) => (s: string) =>
	process.stdout.isTTY || process.env.CI ? `\x1b[${code}m${s}\x1b[0m` : s;
const red = color(31);
const green = color(32);
const dim = color(2);

async function main(): Promise<number> {
	const { rules, setups: all } = await worlds();
	const ruleOf = (id: string) => rules.find((r) => r.id === id)!;
	if (process.argv.includes('--rules')) {
		for (const r of rules) console.log(`${r.id}\n    ${r.says}\n    ${dim(r.means)}`);
		return 0;
	}
	const world = arg('world');
	const only = arg('only');
	const oneBug = arg('bug');
	const bugs = BUGS.filter((b) =>
		oneBug ? b.id === oneBug : !only && (!world || b.world === world)
	);
	if (oneBug && bugs.length === 0) throw new Error(`no bug "${oneBug}" in bugs.ts`);
	const setups: Setup[] = oneBug
		? []
		: all
				.filter((s) => (!world || s.world === world) && (!only || s.name.includes(only)))
				.map(({ world, name }) => ({ world, name }));
	if (!oneBug && setups.length === 0) throw new Error('no setup matches');

	const count = Number(arg('workers') ?? Math.max(1, Math.min(6, Math.floor(cpuBudget() / 2))));
	const needsDb = [...setups, ...bugs].some((x) => x.world === 'server');
	const databases = Array.from({ length: count }, (_, i) => (needsDb ? shardDatabase(i + 1) : ''));
	const admin = needsDb ? postgres(PG_ADMIN_URL, { max: 1, onnotice: () => {} }) : null;
	if (admin) await dropStaleDatabases(admin);

	const problems: string[] = [];
	for (const { id } of rules)
		if (!BUGS.some((b) => b.rule === id) && !KNOWN.some((k) => k.rule === id))
			problems.push(`${red('unproven')} rule ${id}: place a bug in bugs.ts that breaks it.`);
	const seenKnown = new Set<string>();
	const began = performance.now();
	let orders = 0;
	const explain = (rule: string, trace: readonly string[]) =>
		`    ${red(rule)}  ${ruleOf(rule).says}\n    ${ruleOf(rule).means}\n` +
		trace.map((step, i) => `      ${i + 1}. ${step}`).join('\n');

	const setupQueue = setups.slice();
	const bugQueue = bugs.slice();
	const slot = async (database: string) => {
		if (database) await resetDatabase(database, { seed: false });
		if (setupQueue.length > 0) {
			const w = await worker(database);
			try {
				for (let setup = setupQueue.shift(); setup; setup = setupQueue.shift()) {
					const from = performance.now();
					const report = await w.run(setup);
					orders += report.orders;
					for (const { rule, trace } of report.violations) {
						const known = knownFor(setup, rule);
						for (const k of known) seenKnown.add(k.id);
						const text = `${setup.world}, ${setup.name}\n${explain(rule, trace)}`;
						if (known.length === 0) problems.push(`${red('broken')} in ${text}`);
						else if (only) console.log(`known (${known.map((k) => k.id)}) in ${text}`);
					}
					if (only)
						console.log(
							dim(
								`${setup.name}: ${report.orders} orders, ${Math.round(performance.now() - from)} ms`
							)
						);
				}
			} finally {
				w.end();
			}
		}
		for (let bug = bugQueue.shift(); bug; bug = bugQueue.shift()) {
			const w = await worker(database, bug.id);
			try {
				let caught = '';
				// Where the rule is broken anyway, breaking it proves nothing.
				const where = all.filter(
					(s) => s.world === bug.world && bug.where.test(s.name) && !knownFor(s, bug.rule).length
				);
				for (const { world, name } of where) {
					const report = await w.run({ world, name, until: bug.rule });
					const hit = report.violations.find((v) => v.rule === bug.rule);
					if (!hit) continue;
					caught = `after ${report.orders} orders of "${name}"`;
					if (oneBug) console.log(`${bug.story}\n  ${name}\n${explain(hit.rule, hit.trace)}`);
					break;
				}
				if (caught) console.log(`${green('caught')} ${bug.id} ${dim(`${bug.rule}, ${caught}`)}`);
				else
					problems.push(
						`${red('missed')} the placed bug ${bug.id} (${bug.story}): ${bug.rule} holds in ${where.length} setups`
					);
			} finally {
				w.end();
			}
		}
	};
	try {
		await Promise.all(databases.map(slot));
	} finally {
		for (const name of admin ? databases : [])
			await admin!.unsafe(`drop database if exists "${name}" with (force)`);
		await admin?.end();
	}

	if (!only && !oneBug)
		for (const k of KNOWN)
			if (!k.elusive && (!world || k.rule.startsWith(`${world}.`)) && !seenKnown.has(k.id))
				problems.push(
					`${green('fixed?')} ${k.id} is not found any more: delete its entry in known.ts, so that ${k.rule} guards it.`
				);
	if (seenKnown.size > 0 && !only) {
		console.log(`\n${seenKnown.size} known findings (known.ts), still there:`);
		for (const k of KNOWN) if (seenKnown.has(k.id)) console.log(`  ${k.id} ${dim(k.rule)}`);
	}
	for (const p of problems) console.log(`\n${p}`);
	const seconds = ((performance.now() - began) / 1000).toFixed(0);
	console.log(
		`\n${problems.length ? red('failed') : green('ok')}: ${setups.length} setups, ${orders.toLocaleString('en')} orders, ${bugs.length} placed bugs, ${problems.length} problems ${dim(`(${seconds} s, ${count} workers)`)}`
	);
	return problems.length ? 1 : 0;
}

if (import.meta.main) {
	const database = process.env.ORDERS_WORKER;
	if (database) await work(database === 'none' ? '' : database);
	else process.exit(await main());
}
