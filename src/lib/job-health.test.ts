import { describe, expect, test } from 'bun:test';
import { JobHealth } from './job-health.ts';

function setup() {
	let now = 1_000_000;
	const h = new JobHealth(() => now);
	return { h, advance: (ms: number) => (now += ms) };
}
const MIN = 60_000;

describe('periodic job', () => {
	test('ok → stale without a success → ok again', () => {
		const { h, advance } = setup();
		h.register('w', { periodic: true, staleAfterMs: 5 * MIN });
		expect(h.state('w', true)).toBe('ok'); // just started, no pass yet
		advance(4 * MIN);
		expect(h.state('w', true)).toBe('ok');
		advance(2 * MIN);
		expect(h.state('w', true)).toBe('stale');
		h.success('w');
		expect(h.state('w', true)).toBe('ok');
		advance(5 * MIN + 1);
		expect(h.state('w', true)).toBe('stale');
	});
	test('a failing pass does not refresh lastRunAt', () => {
		const { h, advance } = setup();
		h.register('w', { periodic: true, staleAfterMs: 5 * MIN });
		h.success('w');
		advance(3 * MIN);
		h.failure('w', new Error('db'));
		advance(3 * MIN);
		expect(h.state('w', true)).toBe('stale');
	});
});

describe('event-driven job', () => {
	test('idle is ok; stale only after failing too long; recovery resets', () => {
		const { h, advance } = setup();
		h.register('p', { periodic: false, staleAfterMs: 5 * MIN });
		advance(24 * 60 * MIN);
		expect(h.state('p', true)).toBe('ok');
		h.failure('p', new Error('x'));
		advance(4 * MIN);
		expect(h.state('p', true)).toBe('ok');
		advance(2 * MIN);
		expect(h.state('p', true)).toBe('stale');
		expect(h.success('p')).toBe(true);
		expect(h.state('p', true)).toBe('ok');
	});
});

test('off wins when the feature is not in use', () => {
	const { h, advance } = setup();
	h.register('w', { periodic: true, staleAfterMs: MIN });
	advance(10 * MIN);
	expect(h.state('w', false)).toBe('off');
});

test('failure streak: only the first failure and the recovery are news', () => {
	const { h, advance } = setup();
	h.register('p', { periodic: false, staleAfterMs: MIN });
	expect(h.success('p')).toBe(false);
	expect(h.failure('p', new Error('a'))).toBe(true);
	advance(1000);
	expect(h.failure('p', 'b')).toBe(false);
	expect(h.snapshot('p')).toMatchObject({ lastError: 'b', failingSince: 1_000_000 });
	expect(h.success('p')).toBe(true);
	expect(h.success('p')).toBe(false);
	expect(h.failure('p', new Error('c'))).toBe(true);
});
