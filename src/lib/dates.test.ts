import { describe, expect, test } from 'bun:test';
import {
	addDays,
	daysBetween,
	endOfQuarter,
	formatDayLabel,
	formatDecimal,
	formatHours,
	formatMinutes,
	isISODay,
	minuteOfDay,
	nextDayStart,
	startOfQuarter,
	startOfWeek,
	todayISO,
	weekDays,
	weekMonthLabel,
	weekRangeLabel,
	weekdayIndex
} from './dates.ts';

describe('dates', () => {
	test('addDays crosses month/year and DST boundaries', () => {
		expect(addDays('2026-10-24', 2)).toBe('2026-10-26'); // EU DST end
		expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
		expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
	});

	test('weeks start on Monday', () => {
		expect(weekdayIndex('2026-11-16')).toBe(0); // Monday
		expect(weekdayIndex('2026-11-22')).toBe(6); // Sunday
		expect(startOfWeek('2026-11-22')).toBe('2026-11-16');
		expect(weekDays('2026-11-18')).toEqual([
			'2026-11-16',
			'2026-11-17',
			'2026-11-18',
			'2026-11-19',
			'2026-11-20',
			'2026-11-21',
			'2026-11-22'
		]);
	});

	test('startOfQuarter', () => {
		expect(startOfQuarter('2026-11-18')).toBe('2026-10-01');
		expect(startOfQuarter('2026-03-31')).toBe('2026-01-01');
	});

	test('endOfQuarter', () => {
		expect(endOfQuarter('2026-11-18')).toBe('2026-12-31');
		expect(endOfQuarter('2026-01-01')).toBe('2026-03-31');
		expect(endOfQuarter('2028-05-02')).toBe('2028-06-30');
		expect(endOfQuarter('2026-09-30')).toBe('2026-09-30');
	});

	test('daysBetween counts calendar days (DST-safe)', () => {
		expect(daysBetween('2026-10-01', '2026-11-18')).toBe(48);
		expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2);
		expect(daysBetween('2026-11-18', '2026-11-16')).toBe(-2);
	});

	test('todayISO respects the timezone', () => {
		const instant = new Date('2026-11-18T23:30:00Z');
		expect(todayISO('UTC', instant)).toBe('2026-11-18');
		expect(todayISO('Europe/Berlin', instant)).toBe('2026-11-19');
	});

	test('isISODay', () => {
		expect(isISODay('2026-02-28')).toBe(true);
		expect(isISODay('2026-02-30')).toBe(false);
		expect(isISODay('26-2-1')).toBe(false);
	});

	test('formatting', () => {
		expect(formatMinutes(570)).toBe('09:30');
		expect(formatHours(10.46)).toBe('10.5h');
		expect(formatHours(3)).toBe('3h');
	});

	test('minuteOfDay is timezone-aware and never exceeds 1439', () => {
		const instant = new Date('2026-11-18T13:45:00Z');
		expect(minuteOfDay(instant, 'UTC')).toBe(13 * 60 + 45);
		expect(minuteOfDay(instant, 'America/New_York')).toBe(8 * 60 + 45); // UTC−5
		expect(minuteOfDay(new Date('2026-11-19T04:59:00Z'), 'UTC')).toBe(4 * 60 + 59);
	});

	test('weekRangeLabel: same month, spanning months and a year end', () => {
		expect(weekRangeLabel('2026-11-09')).toBe('Nov 9 – 15');
		expect(weekRangeLabel('2026-10-26')).toBe('Oct 26 – Nov 1');
		expect(weekRangeLabel('2026-12-28')).toBe('Dec 28 – Jan 3');
	});

	test('weekMonthLabel names the month, or both months when a week spans two', () => {
		expect(weekMonthLabel('2026-10-12')).toBe('October 2026'); // Mon 12 – Sun 18
		expect(weekMonthLabel('2026-11-16')).toBe('November 2026');
		expect(weekMonthLabel('2026-10-26')).toBe('Oct – Nov 2026'); // Mon 26 – Sun 1 Nov
		// A week spanning a year end names both years.
		expect(weekMonthLabel('2026-12-28')).toBe('Dec 2026 – Jan 2027');
	});

	test('German labels: own range pattern, decimal comma, unit after a narrow space', () => {
		expect(weekRangeLabel('2026-11-09', 'de-DE')).toBe('9.–15. Nov.');
		expect(weekRangeLabel('2026-10-26', 'de-DE')).toBe('26. Okt. – 1. Nov.');
		expect(weekMonthLabel('2026-11-16', 'de-DE')).toBe('November 2026');
		expect(weekMonthLabel('2026-12-28', 'de-DE')).toBe('Dez. 2026 – Jan. 2027');
		expect(formatDayLabel('2026-11-16', { weekday: 'short' }, 'de-DE')).toBe('Mo');
		expect(formatHours(10.46, 'de-DE')).toBe('10,5\u202fh');
		expect(formatHours(3, 'de-DE')).toBe('3\u202fh');
	});
});

describe('nextDayStart', () => {
	const zone = 'Europe/Berlin';
	test('the next midnight in the zone, to the millisecond', () => {
		// 2026-11-22 21:30:15.250 in Berlin (UTC+1) → 2026-11-23 00:00 Berlin = 23:00Z.
		const now = new Date('2026-11-22T20:30:15.250Z');
		expect(nextDayStart(now, zone)).toBe(Date.parse('2026-11-22T23:00:00Z'));
		expect(todayISO(zone, new Date(nextDayStart(now, zone)))).toBe('2026-11-23');
		expect(todayISO(zone, new Date(nextDayStart(now, zone) - 1))).toBe('2026-11-22');
	});
	test('right after midnight: a whole day ahead', () => {
		const now = new Date('2026-11-22T23:00:00Z'); // 00:00 Berlin, Nov 23
		expect(nextDayStart(now, zone)).toBe(Date.parse('2026-11-23T23:00:00Z'));
	});
	test('DST: a 23-hour and a 25-hour day', () => {
		// 2026-03-29: clocks jump 02:00 → 03:00 in Berlin. 01:00 local (00:00Z) → midnight = 22:00Z.
		expect(nextDayStart(new Date('2026-03-29T00:00:00Z'), zone)).toBe(
			Date.parse('2026-03-29T22:00:00Z')
		);
		// 2026-10-25: 03:00 → 02:00. 01:00 local (23:00Z the day before) → midnight = 23:00Z.
		expect(nextDayStart(new Date('2026-10-24T23:00:00Z'), zone)).toBe(
			Date.parse('2026-10-25T23:00:00Z')
		);
	});
	test('UTC', () => {
		expect(nextDayStart(new Date('2026-11-22T10:00:00Z'), 'UTC')).toBe(
			Date.parse('2026-11-23T00:00:00Z')
		);
	});
});

describe('cached formatters', () => {
	// Zones no other test uses, so their cache entries are cold when the count test runs.
	test('500 todayISO / minuteOfDay calls construct at most one formatter each', () => {
		const Real = Intl.DateTimeFormat;
		let constructed = 0;
		class Counting extends Real {
			constructor(...args: ConstructorParameters<typeof Real>) {
				super(...args);
				constructed += 1;
			}
		}
		const intl = Intl as unknown as { DateTimeFormat: typeof Real };
		intl.DateTimeFormat = Counting as unknown as typeof Real;
		const base = Date.parse('2026-06-21T12:00:00Z');
		try {
			for (let i = 0; i < 500; i++) todayISO('Australia/Sydney', new Date(base + i * 60_000));
			expect(constructed).toBeLessThanOrEqual(1);
			constructed = 0;
			for (let i = 0; i < 500; i++) minuteOfDay(new Date(base + i * 60_000), 'Australia/Darwin');
			expect(constructed).toBeLessThanOrEqual(1);
		} finally {
			intl.DateTimeFormat = Real;
		}
		// The cached formatter still formats correctly (Sydney is UTC+10 in June).
		expect(todayISO('Australia/Sydney', new Date(base))).toBe('2026-06-21');
	});

	test('cached output equals a fresh formatter across DST boundaries and zones', () => {
		const zones = ['Europe/Berlin', 'America/New_York', 'Pacific/Auckland', 'UTC'];
		// Around the EU (29 Mar, 25 Oct 2026) and US (1 Nov 2026) transitions, a southern-
		// hemisphere year end and a plain summer day.
		const instants = [
			'2026-03-29T00:59:59Z',
			'2026-03-29T01:30:00Z',
			'2026-10-24T23:30:00Z',
			'2026-10-25T00:30:00Z',
			'2026-11-01T05:30:00Z',
			'2026-11-01T06:30:00Z',
			'2026-12-31T23:30:00Z',
			'2026-06-21T12:00:00Z'
		];
		for (const zone of zones) {
			const day = new Intl.DateTimeFormat('en-CA', {
				timeZone: zone,
				year: 'numeric',
				month: '2-digit',
				day: '2-digit'
			});
			const minute = new Intl.DateTimeFormat('en-US', {
				hourCycle: 'h23',
				hour: '2-digit',
				minute: '2-digit',
				timeZone: zone
			});
			for (const iso of instants) {
				const d = new Date(iso);
				expect(todayISO(zone, d)).toBe(day.format(d));
				const s = minute.format(d);
				expect(minuteOfDay(d, zone)).toBe(Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5)));
			}
		}
	});

	test('the runtime-zone cache equals a fresh formatter too', () => {
		const d = new Date('2026-11-18T23:30:00Z');
		expect(todayISO(undefined, d)).toBe(
			new Intl.DateTimeFormat('en-CA', {
				year: 'numeric',
				month: '2-digit',
				day: '2-digit'
			}).format(d)
		);
		const s = new Intl.DateTimeFormat('en-US', {
			hourCycle: 'h23',
			hour: '2-digit',
			minute: '2-digit'
		}).format(d);
		expect(minuteOfDay(d)).toBe(Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5)));
	});

	test('cached labels and numbers equal fresh formatters', () => {
		const day = new Date('2026-11-16T00:00:00Z');
		expect(formatDayLabel('2026-11-16', { weekday: 'long', month: 'long', day: 'numeric' })).toBe(
			new Intl.DateTimeFormat('en-US', {
				weekday: 'long',
				month: 'long',
				day: 'numeric',
				timeZone: 'UTC'
			}).format(day)
		);
		expect(formatDayLabel('2026-11-16', { weekday: 'short' }, 'de-DE')).toBe(
			new Intl.DateTimeFormat('de-DE', { weekday: 'short', timeZone: 'UTC' }).format(day)
		);
		expect(formatDecimal(1234.56, 'de-DE')).toBe(
			new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(1234.56)
		);
		expect(formatDecimal(10.46)).toBe('10.46');
	});
});
