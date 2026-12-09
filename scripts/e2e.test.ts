import { describe, expect, test } from 'bun:test';
import { cpuBudget, defaultShards } from './e2e.ts';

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
