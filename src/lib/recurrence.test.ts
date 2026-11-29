import { describe, expect, test } from 'bun:test';
import {
	MAX_RANGE_DAYS,
	formatRule,
	isOccurrence,
	occurrencesBetween,
	parseRepeatPreset,
	parseRule,
	presetRule,
	rulePreset
} from './recurrence.ts';
import { addDays } from './dates.ts';

// 2026-11-23 is a Monday.
const MON = '2026-11-23';

describe('parseRule / formatRule', () => {
	test('accepts the subset and round-trips canonically', () => {
		expect(parseRule('FREQ=DAILY')).toEqual({
			freq: 'DAILY',
			interval: 1,
			byDay: [],
			byMonthDay: null
		});
		const weekly = parseRule('freq=weekly;byday=we,mo,mo;interval=2');
		expect(weekly).toEqual({ freq: 'WEEKLY', interval: 2, byDay: [0, 2], byMonthDay: null });
		expect(formatRule(weekly!)).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE');
		expect(formatRule(parseRule('FREQ=MONTHLY;BYMONTHDAY=31')!)).toBe('FREQ=MONTHLY;BYMONTHDAY=31');
	});
	test('rejects anything outside it', () => {
		for (const bad of [
			'',
			'FREQ=YEARLY',
			'FREQ=DAILY;COUNT=3',
			'FREQ=DAILY;INTERVAL=0',
			'FREQ=DAILY;INTERVAL=100',
			'FREQ=DAILY;INTERVAL=1.5',
			'FREQ=DAILY;BYDAY=MO',
			'FREQ=WEEKLY;BYDAY=XX',
			'FREQ=WEEKLY;BYMONTHDAY=3',
			'FREQ=MONTHLY;BYMONTHDAY=32',
			'FREQ=MONTHLY;BYMONTHDAY=0',
			'FREQ=DAILY;FREQ=WEEKLY',
			'FREQ=DAILY=1',
			'FREQ'
		])
			expect(parseRule(bad)).toBeNull();
	});
});

describe('presets', () => {
	test('parseRepeatPreset: empty = none, unknown = null', () => {
		expect(parseRepeatPreset('')).toBe('none');
		expect(parseRepeatPreset(null)).toBe('none');
		expect(parseRepeatPreset('weekly')).toBe('weekly');
		expect(parseRepeatPreset('yearly')).toBeNull();
	});
	test('presetRule anchors on the start day and rulePreset reads it back', () => {
		const wed = addDays(MON, 2);
		expect(presetRule('none', wed)).toBeNull();
		expect(presetRule('weekly', wed)).toBe('FREQ=WEEKLY;BYDAY=WE');
		expect(presetRule('monthly', '2026-01-31')).toBe('FREQ=MONTHLY;BYMONTHDAY=31');
		for (const p of ['daily', 'weekdays', 'weekly', 'monthly'] as const)
			expect(rulePreset(presetRule(p, wed)!, wed)).toBe(p);
		expect(rulePreset('FREQ=WEEKLY;BYDAY=MO', wed)).toBe('custom');
		expect(rulePreset('FREQ=WEEKLY', wed)).toBe('weekly');
		expect(rulePreset('FREQ=DAILY;INTERVAL=2', wed)).toBe('custom');
		expect(rulePreset('nonsense', wed)).toBe('custom');
	});
});

describe('isOccurrence', () => {
	test('the start day always counts, earlier days never', () => {
		const r = parseRule('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR')!;
		const sat = addDays(MON, 5);
		expect(isOccurrence(r, sat, sat)).toBe(true);
		expect(isOccurrence(r, sat, addDays(sat, 1))).toBe(false);
		expect(isOccurrence(r, sat, addDays(sat, 2))).toBe(true);
		expect(isOccurrence(r, sat, addDays(sat, -1))).toBe(false);
	});
	test('daily and weekly intervals', () => {
		const daily2 = parseRule('FREQ=DAILY;INTERVAL=2')!;
		expect([0, 1, 2, 3, 4].map((n) => isOccurrence(daily2, MON, addDays(MON, n)))).toEqual([
			true,
			false,
			true,
			false,
			true
		]);
		// Every other week on Mon + Thu, starting on a Thursday: weeks count from its Monday.
		const thu = addDays(MON, 3);
		const biweekly = parseRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH')!;
		expect(isOccurrence(biweekly, thu, addDays(MON, 7))).toBe(false);
		expect(isOccurrence(biweekly, thu, addDays(MON, 14))).toBe(true);
		expect(isOccurrence(biweekly, thu, addDays(thu, 14))).toBe(true);
	});
	test('monthly skips months without the day', () => {
		const r = parseRule('FREQ=MONTHLY')!;
		expect(isOccurrence(r, '2026-01-31', '2026-02-28')).toBe(false);
		expect(isOccurrence(r, '2026-01-31', '2026-03-31')).toBe(true);
		expect(isOccurrence(r, '2026-01-31', '2026-04-30')).toBe(false);
		const quarterly = parseRule('FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=15')!;
		expect(isOccurrence(quarterly, '2026-11-02', '2026-11-15')).toBe(true);
		expect(isOccurrence(quarterly, '2026-11-02', '2026-12-15')).toBe(false);
		expect(isOccurrence(quarterly, '2026-11-02', '2027-02-15')).toBe(true);
	});
});

describe('occurrencesBetween', () => {
	const series = {
		recurrenceRule: 'FREQ=DAILY',
		startDay: addDays(MON, 1),
		endDay: null,
		skippedDays: [] as string[]
	};
	test('clips to the start and end day and leaves out skipped days', () => {
		expect(occurrencesBetween(series, MON, addDays(MON, 3))).toEqual([
			addDays(MON, 1),
			addDays(MON, 2),
			addDays(MON, 3)
		]);
		expect(
			occurrencesBetween(
				{ ...series, endDay: addDays(MON, 4), skippedDays: [addDays(MON, 2)] },
				MON,
				addDays(MON, 6)
			)
		).toEqual([addDays(MON, 1), addDays(MON, 3), addDays(MON, 4)]);
	});
	test('bad input yields nothing', () => {
		expect(occurrencesBetween(series, addDays(MON, 3), MON)).toEqual([]);
		expect(occurrencesBetween(series, MON, addDays(MON, MAX_RANGE_DAYS + 1))).toEqual([]);
		expect(occurrencesBetween({ ...series, recurrenceRule: 'FREQ=HOURLY' }, MON, MON)).toEqual([]);
		expect(occurrencesBetween(series, 'nope', MON)).toEqual([]);
	});
});
