import { describe, expect, test } from 'bun:test';
import { cpuBudget, defaultShards, shardPlan } from './e2e.ts';

describe('e2e runner: shards from the CPU budget', () => {
	test('a cgroup quota below the core count wins', () => {
		expect(cpuBudget(20, '800000 100000\n')).toBe(8);
		expect(cpuBudget(4, '800000 100000\n')).toBe(4);
	});

	test('no quota (or no cgroup file): the cores', () => {
		expect(cpuBudget(12, 'max 100000\n')).toBe(12);
		expect(cpuBudget(12, null)).toBe(12);
	});

	test('half the budget at about two CPUs per shard, between one and four', () => {
		expect(defaultShards(8)).toBe(2);
		expect(defaultShards(1)).toBe(1);
		expect(defaultShards(64)).toBe(4);
	});
});

describe('e2e runner: shards over several machines (`--part`)', () => {
	test('one machine runs them all', () => {
		expect(shardPlan(2)).toEqual({ mine: [1, 2], total: 2 });
	});

	test('the parts together run every shard exactly once', () => {
		const parts = [1, 2, 3, 4].map((i) => shardPlan(2, `${i}/4`));
		expect(parts.flatMap((p) => p.mine)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		expect(parts.every((p) => p.total === 8)).toBe(true);
	});

	test('a part or shard count that would leave tests out is refused', () => {
		for (const part of ['0/4', '5/4', '1', '', 'a/b']) expect(() => shardPlan(2, part)).toThrow();
		for (const n of [0, 1.5, NaN]) expect(() => shardPlan(n, '1/4')).toThrow();
	});
});
