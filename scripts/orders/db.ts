/**
 * The database client the checker steers. The app's code runs unchanged on a real Postgres, but
 * each concurrent operation (an {@link Actor}) has its own connection and stops before every
 * statement, before its commit, and once more after it (the answer is on its way back). The
 * checker decides who goes on. An actor that runs into another one's row lock is `blocked`
 * until Postgres lets it through, exactly as in production.
 *
 * Statements of one actor run one after another, also those of a `Promise.all`.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../../src/lib/server/db/schema.ts';
import type { Touch } from './explore.ts';

export { schema };

const DAY_TYPES = ['1184', '1114', '1082', '1083', '1182', '1185', '1115', '1231'];
type Client = postgres.Sql;
let direct: Client;
let watcher: Client;
/** The actors' backends. */
let pids: number[] = [];

const connect = (url: string) => {
	const client = postgres(url, {
		max: 1,
		onnotice: () => {},
		// A deadlock is a finding, not something to wait a second for.
		connection: { synchronous_commit: 'off', deadlock_timeout: '30ms' } as never
	});
	drizzle(client); // sets the date parsers drizzle expects
	return client;
};

/** The locks of `server/locks.ts`: the second key of `pg_advisory_xact_lock`. */
const LOCKS: Record<string, string> = { 1: 'the timer', 2: 'the lists' };
const lockIn = (sql: string) => LOCKS[sql.match(/pg_advisory_xact_lock\(\d+, (\d)\)/)?.[1] ?? ''];

/* ── What a statement touches ──────────────────────────────────────────────────────── */

/** Rows that go along when a row of the key is deleted (`on delete cascade`). */
const CASCADE: Record<string, string[]> = {
	tasks: ['blocks', 'sessions', 'pomodoro_runs'],
	task_series: ['tasks'],
	quests: ['tasks', 'task_series', 'blocks', 'sessions', 'pomodoro_runs']
};
/** Rows a new row points to (the foreign key locks them against deletion). */
const PARENTS: Record<string, string[]> = {
	tasks: ['quests', 'task_series'],
	task_series: ['quests'],
	blocks: ['tasks'],
	sessions: ['tasks'],
	pomodoro_runs: ['tasks']
};

/**
 * `t` = the committed rows of table t, `t#` = its row locks. A statement inside a transaction
 * writes only locks; the commit writes the rows. Whole tables: coarse, so it may call two
 * steps dependent that aren't (costs time), never the other way round.
 */
export function touchOf(sql: string, rows: number, tx: boolean) {
	const reads = new Set<string>();
	const writes = new Set<string>();
	const dirty = new Set<string>();
	for (const [, t] of sql.matchAll(/\b(?:from|join)\s+"(\w+)"/gi)) reads.add(t);
	const target = sql.match(/^\s*(insert into|update|delete from)\s+"(\w+)"/i);
	if (target) {
		const [, verb, table] = target;
		reads.add(table);
		const insert = /insert/i.test(verb);
		if (insert || rows > 0) {
			dirty.add(table);
			if (/delete/i.test(verb)) for (const t of CASCADE[table] ?? []) dirty.add(t);
			if (!/delete/i.test(verb)) for (const t of PARENTS[table] ?? []) reads.add(t).add(`${t}#`);
		}
	}
	if (/\bfor update\b/i.test(sql) && rows > 0)
		for (const [, t] of sql.matchAll(/\bfrom\s+"(\w+)"/gi)) writes.add(`${t}#`);
	if (lockIn(sql)) writes.add(`${lockIn(sql)}#`);
	for (const t of dirty) {
		writes.add(`${t}#`);
		if (!tx) writes.add(t);
	}
	return { reads, writes, dirty };
}

/* ── Actors ────────────────────────────────────────────────────────────────────────── */

const acting = new AsyncLocalStorage<Actor>();

export type Outcome = { ok: true; value: unknown } | { ok: false; error: unknown };

export class Actor {
	outcome: Outcome | null = null;
	blocked = false;
	/** Transactions it has heard back from. */
	transactions = 0;
	/** What the step it just made touched. */
	touch: { reads: Set<string>; writes: Set<string> } = { reads: new Set(), writes: new Set() };

	#gates: { label: string; open: () => void }[] = [];
	#running = 0;
	#open = false;
	#dirty = new Set<string>();
	#locked = new Set<string>();
	#pid = 0;
	#client: Client;

	constructor(
		readonly name: string,
		client: Client,
		pid: number
	) {
		this.#client = client;
		this.#pid = pid;
	}

	start(run: () => Promise<unknown>): void {
		void acting.run(this, run).then(
			(value) => (this.outcome = { ok: true, value }),
			(error) => (this.outcome = { ok: false, error })
		);
	}

	/** It stands at a gate, or it is finished. */
	get parked(): boolean {
		return this.outcome !== null || (this.#running === 0 && this.#gates.length > 0);
	}

	/** Through the gate it stands at. */
	go(): void {
		this.touch = { reads: new Set(), writes: new Set() };
		const gate = this.#gates.shift()!;
		this.#running++;
		gate.open();
	}

	label(): string {
		return this.#gates[0]?.label ?? '';
	}

	/** Is it about to take a lock (`server/locks.ts`) that `other` holds? */
	waitsFor(other: Actor): boolean {
		const wanted = Object.values(LOCKS).find((lock) => this.label() === `lock ${lock}`);
		return wanted !== undefined && other !== this && other.#locked.has(`${wanted}#`);
	}

	async #gate(label: string): Promise<void> {
		await new Promise<void>((open) => this.#gates.push({ label, open }));
	}

	async query(sql: string, params: unknown[], values: boolean, tx = false): Promise<unknown> {
		// In the app it would run on another connection: outside the transaction, and possibly
		// waiting forever for it.
		if (this.#open && !tx) throw new Error(`"${short(sql)}" beside its own open transaction`);
		await this.#gate(short(sql));
		try {
			const query = this.#client.unsafe(sql, params as never[]);
			const rows = (await (values ? query.values() : query)) as unknown[] & { count: number };
			const { reads, writes, dirty } = touchOf(sql, Math.max(rows.length, rows.count ?? 0), tx);
			for (const r of reads) this.touch.reads.add(r);
			for (const w of writes) this.touch.writes.add(w);
			if (tx) {
				for (const t of dirty) this.#dirty.add(t);
				for (const w of writes) this.#locked.add(w);
			}
			return rows;
		} finally {
			this.#running--;
		}
	}

	async transaction<T>(run: (client: unknown) => Promise<T>): Promise<T> {
		await this.#client.unsafe('begin');
		this.#open = true;
		let result: T;
		try {
			result = await run(fakeClient(true));
		} catch (error) {
			await this.#end('rollback');
			throw error;
		}
		await this.#end('commit');
		return result;
	}

	async #end(how: 'commit' | 'rollback'): Promise<void> {
		await this.#gate(how);
		try {
			await this.#client.unsafe(how);
			this.#open = false;
			for (const w of this.#locked) this.touch.writes.add(w);
			if (how === 'commit') for (const t of this.#dirty) this.touch.writes.add(t);
			this.#dirty.clear();
			this.#locked.clear();
		} finally {
			this.#running--;
		}
		await this.#gate(`hear back from the ${how}`);
		this.#running--;
		this.transactions++;
	}

	/** Wait until it is parked, finished or waits for a lock. */
	async rest(): Promise<void> {
		for (let i = 0; ; i++) {
			await new Promise<void>((resolve) => setImmediate(resolve));
			if (this.parked) {
				this.blocked = false;
				return;
			}
			if (i < 20) continue;
			// Only another actor counts: an autovacuum also takes locks, but goes away by itself.
			const [{ waits }] = await watcher.unsafe(
				`select pg_blocking_pids(${this.#pid}) && '{${pids.join()}}'::int[] as waits`
			);
			if (waits && !this.parked) {
				this.blocked = true;
				return;
			}
		}
	}
}

/** `select … from "sessions" … for update` → `lock sessions`. */
function short(sql: string): string {
	if (lockIn(sql)) return `lock ${lockIn(sql)}`;
	const table = sql.match(/\b(?:from|into|update)\s+"(\w+)"/i)?.[1] ?? '?';
	const verb = sql.match(/^\s*(\w+)/)![1].toLowerCase();
	return `${verb === 'select' ? (/for update/i.test(sql) ? 'lock' : 'read') : verb} ${table}`;
}

function fakeClient(tx: boolean): unknown {
	const run = (sql: string, params: unknown[] = [], values: boolean) => {
		const actor = acting.getStore();
		if (actor) return actor.query(sql, params, values, tx);
		const query = direct.unsafe(sql, params as never[]);
		return values ? query.values() : query;
	};
	return {
		options: {
			parsers: Object.fromEntries(DAY_TYPES.map((t) => [t, (v: unknown) => v])),
			serializers: {}
		},
		unsafe: (sql: string, params?: unknown[]) => ({
			values: () => run(sql, params, true),
			then: (ok: never, no: never) =>
				Promise.resolve(run(sql, params, false) as Promise<unknown>).then(ok, no)
		}),
		begin: async (body: (client: unknown) => Promise<unknown>) => {
			const actor = acting.getStore();
			if (actor) return actor.transaction(body);
			await direct.unsafe('begin');
			try {
				const result = await body(fakeClient(true));
				await direct.unsafe('commit');
				return result;
			} catch (error) {
				await direct.unsafe('rollback');
				throw error;
			}
		}
	};
}

/** `#lib/server/db/index.ts` for the code under test (`load.ts`). */
export const db = drizzle(fakeClient(false) as Client, { schema });
export const closeDb = async (): Promise<void> => {};

/** Connect to `url` with room for `actors` operations at once. */
export async function openDb(url: string, actors: number) {
	direct = connect(url);
	watcher = connect(url);
	const clients: { client: Client; pid: number }[] = [];
	for (let i = 0; i < actors; i++) {
		const client = connect(url);
		const [{ pid }] = await client`select pg_backend_pid() as pid`;
		clients.push({ client, pid });
	}
	pids = clients.map((c) => c.pid);
	// New statistics halfway through would change query plans, and with them the order in which
	// a statement locks its rows: the same order of steps would no longer give the same result.
	const tables = await direct`select tablename as name from pg_tables where schemaname = 'public'`;
	for (const { name } of tables)
		await direct.unsafe(`alter table "${name}" set (autovacuum_enabled = false)`);
	return {
		sql: direct,
		actor: (i: number, name: string) => new Actor(name, clients[i].client, clients[i].pid),
		close: () => Promise.all([direct, watcher, ...clients.map((c) => c.client)].map((c) => c.end()))
	};
}

/** Put `touches` together (a step that let blocked actors continue is theirs, too). */
export const merged = (touches: readonly Touch[]): Touch => ({
	reads: new Set(touches.flatMap((t) => [...t.reads])),
	writes: new Set(touches.flatMap((t) => [...t.writes])),
	all: touches.length > 1 || touches.some((t) => t.all)
});
