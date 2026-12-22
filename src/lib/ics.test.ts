import { describe, expect, test } from 'bun:test';
import {
	expandEvents,
	parseDuration,
	parseIcs,
	parseIcsDate,
	parseLine,
	parseRRule,
	resolveZone,
	ruleDays,
	unfold,
	type IcsOccurrence
} from './ics.ts';

const TZ = 'Europe/Berlin';

function cal(...events: string[]): string {
	return [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		'PRODID:-//test//EN',
		...events.flatMap((e) => [
			'BEGIN:VEVENT',
			...e
				.trim()
				.split('\n')
				.map((l) => l.trim()),
			'END:VEVENT'
		]),
		'END:VCALENDAR'
	].join('\r\n');
}

/** `YYYY-MM-DD HH:MM` (Berlin) of each timed occurrence. */
function berlin(occ: IcsOccurrence[]): string[] {
	const f = new Intl.DateTimeFormat('en-CA', {
		timeZone: TZ,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	});
	return occ.map((o) =>
		o.allDay ? `${o.startDay}..${o.endDay}` : f.format(o.start).replace(',', '')
	);
}

function expand(text: string, from: string, to: string) {
	return expandEvents(parseIcs(text).events, from, to, TZ);
}

describe('lines', () => {
	test('unfolds continuation lines and drops the BOM', () => {
		expect(unfold('﻿SUMMARY:Hello\r\n  World\r\nX:1')).toEqual(['SUMMARY:Hello World', 'X:1']);
		expect(unfold('A:1\n\tb\nB:2')).toEqual(['A:1b', 'B:2']);
	});
	test('reads parameters, also quoted ones with colons', () => {
		expect(parseLine('DTSTART;TZID="Europe/Berlin";VALUE=DATE-TIME:20261130T081500')).toEqual({
			name: 'DTSTART',
			params: { TZID: 'Europe/Berlin', VALUE: 'DATE-TIME' },
			value: '20261130T081500'
		});
		expect(parseLine('ATTENDEE;CN="a:b":mailto:x@y')?.value).toBe('mailto:x@y');
		expect(parseLine('garbage')).toBeNull();
	});
	test('unescapes text', () => {
		const c = parseIcs(cal('UID:1\nDTSTART:20261130T080000Z\nSUMMARY:Math\\, room 2\\nfloor 1'));
		expect(c.events[0].summary).toBe('Math, room 2\nfloor 1');
	});
});

describe('values', () => {
	test('dates and date-times', () => {
		expect(parseIcsDate('20261130')).toEqual({ kind: 'date', day: '2026-11-30' });
		expect(parseIcsDate('20261130T081500Z')).toEqual({
			kind: 'time',
			day: '2026-11-30',
			min: 495,
			zone: 'UTC'
		});
		expect(parseIcsDate('20261130T081500', { TZID: 'Europe/Berlin' })).toMatchObject({ zone: TZ });
		expect(parseIcsDate('20261130T081500')).toMatchObject({ zone: undefined });
		expect(parseIcsDate('2026-11-30')).toBeNull();
		expect(parseIcsDate('20261330')).toBeNull();
	});
	test('zones: IANA, Windows names, prefixed ids, unknown', () => {
		expect(resolveZone('W. Europe Standard Time')).toBe(TZ);
		expect(resolveZone('/mozilla.org/20050126_1/Europe/Berlin')).toBe(TZ);
		expect(resolveZone('America/Argentina/Buenos_Aires')).toBe('America/Argentina/Buenos_Aires');
		expect(resolveZone('Nowhere Standard Time')).toBeUndefined();
	});
	test('durations', () => {
		expect(parseDuration('PT1H30M')).toEqual({ days: 0, ms: 5_400_000 });
		expect(parseDuration('P1W')).toEqual({ days: 7, ms: 0 });
		expect(parseDuration('P1DT2H')).toEqual({ days: 1, ms: 7_200_000 });
		expect(parseDuration('P')).toBeNull();
		expect(parseDuration('PT')).toBeNull();
	});
	test('rules', () => {
		expect(parseRRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=10')).toEqual({
			freq: 'WEEKLY',
			interval: 2,
			count: 10,
			byDay: [
				{ n: 0, wd: 0 },
				{ n: 0, wd: 2 }
			]
		});
		expect(parseRRule('FREQ=MONTHLY;BYDAY=-1FR')?.byDay).toEqual([{ n: -1, wd: 4 }]);
		expect(parseRRule('FREQ=SECONDLY')).toBeNull();
	});
});

describe('parseIcs', () => {
	test('reads the calendar name, skips events without DTSTART and nested alarms', () => {
		const text = cal(
			'UID:a\nDTSTART:20261130T080000Z\nSUMMARY:Ok\nBEGIN:VALARM\nSUMMARY:Alarm\nEND:VALARM',
			'UID:b\nSUMMARY:No start'
		).replace('PRODID', 'X-WR-CALNAME:Timetable\r\nPRODID');
		const c = parseIcs(text);
		expect(c.name).toBe('Timetable');
		expect(c.events.map((e) => e.summary)).toEqual(['Ok']);
	});
});

describe('expandEvents', () => {
	test('a timed event in UTC and one with a TZID', () => {
		const text = cal(
			'UID:1\nDTSTART:20261130T070000Z\nDTEND:20261130T083000Z\nSUMMARY:UTC',
			'UID:2\nDTSTART;TZID=Europe/Berlin:20261201T101500\nDURATION:PT45M\nSUMMARY:Local\nLOCATION:Room 4'
		);
		const occ = expand(text, '2026-11-30', '2026-12-06');
		expect(berlin(occ)).toEqual(['2026-11-30 08:00', '2026-12-01 10:15']);
		expect(occ[1]).toMatchObject({ title: 'Local', location: 'Room 4' });
		if (!occ[1].allDay) expect(occ[1].end - occ[1].start).toBe(45 * 60_000);
	});

	test('floating times use the feed zone, else the server zone', () => {
		const ev = 'UID:1\nDTSTART:20261130T090000\nDTEND:20261130T100000';
		expect(berlin(expand(cal(ev), '2026-11-30', '2026-11-30'))).toEqual(['2026-11-30 09:00']);
		const ny = cal(ev).replace('PRODID', 'X-WR-TIMEZONE:America/New_York\r\nPRODID');
		expect(berlin(expand(ny, '2026-11-30', '2026-11-30'))).toEqual(['2026-11-30 15:00']);
	});

	test('all-day events: one day by default, DTEND exclusive, overlap by day', () => {
		const text = cal(
			'UID:1\nDTSTART;VALUE=DATE:20261202\nSUMMARY:Holiday',
			'UID:2\nDTSTART;VALUE=DATE:20261128\nDTEND;VALUE=DATE:20261201\nSUMMARY:Trip'
		);
		expect(berlin(expand(text, '2026-11-30', '2026-12-06'))).toEqual([
			'2026-11-28..2026-12-01',
			'2026-12-02..2026-12-03'
		]);
		expect(expand(text, '2026-12-03', '2026-12-06')).toEqual([]);
	});

	test('a weekly class keeps its wall time across DST and honours EXDATE', () => {
		const text = cal(`UID:class
DTSTART;TZID=Europe/Berlin:20261019T081500
DTEND;TZID=Europe/Berlin:20261019T094500
RRULE:FREQ=WEEKLY;BYDAY=MO,TH
EXDATE;TZID=Europe/Berlin:20261029T081500
SUMMARY:Physics`);
		// DST ends on Oct 25 2026.
		expect(berlin(expand(text, '2026-10-19', '2026-11-01'))).toEqual([
			'2026-10-19 08:15',
			'2026-10-22 08:15',
			'2026-10-26 08:15'
		]);
	});

	test('COUNT and UNTIL end a series; DTSTART counts', () => {
		const counted = cal('UID:1\nDTSTART:20261102T080000Z\nRRULE:FREQ=DAILY;COUNT=3');
		expect(expand(counted, '2026-11-01', '2026-11-30')).toHaveLength(3);
		const until = cal('UID:1\nDTSTART:20261102T080000Z\nRRULE:FREQ=WEEKLY;UNTIL=20261116T080000Z');
		expect(berlin(expand(until, '2026-11-01', '2026-11-30'))).toEqual([
			'2026-11-02 09:00',
			'2026-11-09 09:00',
			'2026-11-16 09:00'
		]);
	});

	test('a moved occurrence replaces the original; a cancelled one removes it', () => {
		const text = cal(
			'UID:s\nDTSTART:20261102T080000Z\nDTEND:20261102T090000Z\nRRULE:FREQ=DAILY;COUNT=3\nSUMMARY:Lecture',
			'UID:s\nRECURRENCE-ID:20261103T080000Z\nDTSTART:20261103T120000Z\nDTEND:20261103T130000Z\nSUMMARY:Lecture (moved)',
			'UID:s\nRECURRENCE-ID:20261104T080000Z\nDTSTART:20261104T080000Z\nSTATUS:CANCELLED'
		);
		const occ = expand(text, '2026-11-02', '2026-11-08');
		expect(berlin(occ)).toEqual(['2026-11-02 09:00', '2026-11-03 13:00']);
		expect(occ[1].title).toBe('Lecture (moved)');
	});

	test('monthly rules: last Friday, BYSETPOS, a 31st that skips short months', () => {
		const lastFri = parseRRule('FREQ=MONTHLY;BYDAY=-1FR')!;
		expect(ruleDays(lastFri, '2026-01-30', '2026-04-30')).toEqual([
			'2026-01-30',
			'2026-02-27',
			'2026-03-27',
			'2026-04-24'
		]);
		const lastWorkday = parseRRule('FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1')!;
		expect(ruleDays(lastWorkday, '2026-10-30', '2027-01-31')).toEqual([
			'2026-10-30',
			'2026-11-30',
			'2026-12-31',
			'2027-01-29'
		]);
		const the31st = parseRRule('FREQ=MONTHLY')!;
		expect(ruleDays(the31st, '2026-01-31', '2026-06-30')).toEqual([
			'2026-01-31',
			'2026-03-31',
			'2026-05-31'
		]);
	});

	test('yearly, every other week, and a long-running series (skipped periods)', () => {
		expect(ruleDays(parseRRule('FREQ=YEARLY')!, '2024-02-29', '2029-01-01')).toEqual([
			'2024-02-29',
			'2028-02-29'
		]);
		const biweekly = parseRRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU')!;
		expect(ruleDays(biweekly, '2026-11-03', '2026-12-01')).toEqual([
			'2026-11-03',
			'2026-11-17',
			'2026-12-01'
		]);
		const old = cal('UID:1\nDTSTART:20160104T080000Z\nRRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO');
		// 2016-01-04 + n × 14 days: 2026-11-23 is the 284th repeat.
		expect(berlin(expand(old, '2026-11-23', '2026-12-13'))).toEqual([
			'2026-11-23 09:00',
			'2026-12-07 09:00'
		]);
		const monthly = cal('UID:1\nDTSTART:20100115T080000Z\nRRULE:FREQ=MONTHLY');
		expect(berlin(expand(monthly, '2026-11-01', '2026-11-30'))).toEqual(['2026-11-15 09:00']);
	});

	test('an occurrence that started before the range and runs into it is included', () => {
		const text = cal('UID:1\nDTSTART:20261129T220000Z\nDTEND:20261130T020000Z\nRRULE:FREQ=WEEKLY');
		expect(berlin(expand(text, '2026-11-30', '2026-12-05'))).toEqual(['2026-11-29 23:00']);
	});

	test('events far outside the range cost no time zone conversion', () => {
		const old = Array.from(
			{ length: 2000 },
			(_, i) =>
				`UID:${i}\nDTSTART;TZID=America/Santiago:20240${1 + (i % 9)}10T0915${10 + (i % 50)}\nDURATION:PT1H`
		);
		const { events } = parseIcs(
			cal(...old, 'UID:now\nDTSTART;TZID=America/Santiago:20261130T091500\nDURATION:PT1H')
		);
		const Real = Intl.DateTimeFormat;
		const realParts = Real.prototype.formatToParts;
		let constructed = 0;
		let conversions = 0;
		class Counting extends Real {
			constructor(...args: ConstructorParameters<typeof Real>) {
				super(...args);
				constructed += 1;
			}
		}
		const intl = Intl as unknown as { DateTimeFormat: typeof Real };
		intl.DateTimeFormat = Counting as unknown as typeof Real;
		Real.prototype.formatToParts = function (...args) {
			conversions += 1;
			return realParts.apply(this, args);
		};
		try {
			const day = expandEvents(events, '2026-11-30', '2026-11-30', TZ);
			expect(day.map((o) => o.uid)).toEqual(['now']);
		} finally {
			intl.DateTimeFormat = Real;
			Real.prototype.formatToParts = realParts;
		}
		// One formatter per zone at most, and a handful of conversions for the one event shown.
		expect(constructed).toBeLessThanOrEqual(2);
		expect(conversions).toBeLessThan(20);
	});

	test('one-off events that reach the range only through their length or zone are kept', () => {
		const text = cal(
			'UID:long\nDTSTART:20261110T080000Z\nDURATION:P25D',
			'UID:days\nDTSTART;VALUE=DATE:20261101\nDTEND;VALUE=DATE:20261201',
			// 30 November, 22:30 on the date line's far side is 1 December, 11:30 in Berlin.
			'UID:zone\nDTSTART;TZID=Etc/GMT+12:20261130T223000\nDURATION:PT1H',
			// Two days apart on paper: 2 December, 00:30 here is 1 December, 11:30 in Berlin.
			'UID:early\nDTSTART;TZID=Pacific/Kiritimati:20261202T003000\nDURATION:PT1H',
			'UID:past\nDTSTART:20261130T080000Z\nDURATION:PT1H'
		);
		const uids = (day: string) => expand(text, day, day).map((o) => o.uid);
		expect(uids('2026-12-01').sort()).toEqual(['early', 'long', 'zone']);
		expect(uids('2026-11-30').sort()).toEqual(['days', 'long', 'past']);
	});
});
