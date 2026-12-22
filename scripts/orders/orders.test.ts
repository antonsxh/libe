/**
 * The checker itself (`explore.ts`) on examples small enough to count by hand, and that every
 * placed bug still fits the code. The app's rules run in `bun run test:orders`.
 */
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { BUGS, patched } from './bugs.ts';
import { touchOf } from './db.ts';
import { explore, independent, type Touch, type World } from './explore.ts';
import { KNOWN } from './known.ts';
import { exists, forall, iff, implies, orders, same } from './math.ts';

/** Actors that each read a counter and then write it plus one. `seen`: every final value. */
function counters(actors: number, seen: number[], opts: { touch?: boolean; own?: boolean } = {}) {
	return (): World => {
		const stored: Record<string, number> = {};
		const cell = (a: number) => (opts.own ? `n${a}` : 'n');
		const read: (number | null)[] = Array(actors).fill(null);
		const done = Array(actors).fill(false);
		return {
			enabled: () => [...read.keys()].filter((a) => !done[a]).map(String),
			async step(event): Promise<Touch | void> {
				const a = Number(event);
				const first = read[a] === null;
				if (first) read[a] = stored[cell(a)] ?? 0;
				else {
					stored[cell(a)] = read[a]! + 1;
					done[a] = true;
				}
				if (!opts.touch) return { reads: new Set(), writes: new Set(), all: true };
				return { reads: new Set([cell(a)]), writes: new Set(first ? [] : [cell(a)]) };
			},
			broken: () => [],
			brokenAtEnd: () => {
				const sum = Object.values(stored).reduce((x, y) => x + y, 0);
				seen.push(sum);
				return sum === actors ? [] : ['lost update'];
			}
		};
	};
}

describe('explore', () => {
	test('runs every order: (2n)! / 2ⁿ for n actors with two steps', async () => {
		expect((await explore(counters(2, []))).orders).toBe(6);
		expect((await explore(counters(3, []))).orders).toBe(90);
	});

	test('finds the lost update and tells the order that causes it', async () => {
		const { violations } = await explore(counters(2, []));
		expect(violations).toEqual([{ rule: 'lost update', trace: ['0', '1', '0', '1'] }]);
	});

	test('skipping equivalent orders loses no outcome', async () => {
		const all: number[] = [];
		const some: number[] = [];
		const full = await explore(counters(3, all));
		const less = await explore(counters(3, some, { touch: true }));
		expect(less.orders).toBeLessThan(full.orders);
		expect([...new Set(some)].sort()).toEqual([...new Set(all)].sort());
	});

	test('actors that share nothing need one full order', async () => {
		const seen: number[] = [];
		expect((await explore(counters(3, seen, { touch: true, own: true }))).violations).toEqual([]);
		expect(seen).toEqual([3]);
	});

	test('a state seen before is not explored again', async () => {
		let ends = 0;
		const report = await explore(() => {
			let left = ['a', 'b', 'c'];
			return {
				enabled: () => left,
				step: async (e) => void (left = left.filter((x) => x !== e)),
				fingerprint: () => left.join(),
				broken: () => [],
				brokenAtEnd: () => (ends++, [])
			};
		});
		expect(ends).toBe(1);
		expect(report.steps).toBeLessThan(18); // 3! orders of 3 steps
	});

	test('never passes quietly: too many orders and worlds that do not repeat are errors', async () => {
		expect(explore(counters(3, []), { max: 10 })).rejects.toThrow('more than 10 orders');
		let run = 0;
		const moody = (): World => {
			const events = run++ === 0 ? ['a', 'b'] : ['c'];
			let step = 0;
			return {
				enabled: () => (step === 0 ? ['x', 'y'] : step === 1 ? events : []),
				step: async () => void step++,
				broken: () => [],
				brokenAtEnd: () => []
			};
		};
		expect(explore(moody)).rejects.toThrow('not repeatable');
	});
});

test('independent: only steps that share nothing written', () => {
	const t = (reads: string[], writes: string[]): Touch => ({
		reads: new Set(reads),
		writes: new Set(writes)
	});
	expect(independent(t(['a'], []), t(['a'], []))).toBe(true);
	expect(independent(t(['a'], []), t([], ['a']))).toBe(false);
	expect(independent(t([], ['a']), t([], ['a']))).toBe(false);
	expect(independent(t([], ['a']), t([], ['b']))).toBe(true);
	expect(independent({ ...t([], []), all: true }, t([], []))).toBe(false);
});

test('touchOf: reads, locks, cascades and foreign keys', () => {
	const touch = (sql: string, rows: number, tx: boolean) => {
		const { reads, writes } = touchOf(sql, rows, tx);
		return { reads: [...reads].sort(), writes: [...writes].sort() };
	};
	expect(touch('select "id" from "tasks" left join "quests" on true', 3, false)).toEqual({
		reads: ['quests', 'tasks'],
		writes: []
	});
	// A lock only exists when a row was found.
	const lock = 'select "id" from "sessions" where "state" <> $1 for update';
	expect(touch(lock, 1, true).writes).toEqual(['sessions#']);
	expect(touch(lock, 0, true).writes).toEqual([]);
	// Others see a transaction's rows only after its commit, but run into its locks at once.
	const insert = 'insert into "sessions" ("id") values ($1)';
	expect(touch(insert, 1, true)).toEqual({
		reads: ['sessions', 'tasks', 'tasks#'],
		writes: ['sessions#']
	});
	expect(touch(insert, 1, false).writes).toEqual(['sessions', 'sessions#']);
	expect(touch('delete from "tasks" where "id" = $1', 1, true).writes).toEqual([
		'blocks#',
		'pomodoro_runs#',
		'sessions#',
		'tasks#'
	]);
});

test('the words of the rules mean what they say', () => {
	expect(forall([], () => false)).toBe(true);
	expect(exists([], () => true)).toBe(false);
	expect([implies(false, () => false), implies(true, () => false)]).toEqual([true, false]);
	expect([iff(false, false), iff(true, false)]).toEqual([true, false]);
	expect(same({ a: 1, b: [2] }, { b: [2], a: 1 })).toBe(true);
	expect(same([1, 2], [2, 1])).toBe(false);
	expect(orders([1, 2, 3]).map((o) => o.join(''))).toEqual([
		'123',
		'132',
		'213',
		'231',
		'312',
		'321'
	]);
});

describe('placed bugs', () => {
	test.each(BUGS.map((b) => [b.id, b] as const))('%s still fits its file', async (_, bug) => {
		const source = await Bun.file(join(import.meta.dir, '../..', bug.file)).text();
		expect(patched(bug, source)).not.toBe(source);
	});

	test('ids are unique', () => {
		expect(new Set(BUGS.map((b) => b.id)).size).toBe(BUGS.length);
		expect(new Set(KNOWN.map((k) => k.id)).size).toBe(KNOWN.length);
	});
});
