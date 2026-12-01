import { describe, expect, test } from 'bun:test';
import {
	CALENDAR_NAME_MAX,
	coversDay,
	defaultCalendarName,
	isPrivateAddress,
	parseCalendarColor,
	parseCalendarName,
	parseFeedUrl
} from './calendar-feeds.ts';

describe('parseFeedUrl', () => {
	test('normalises webcal and keeps http(s)', () => {
		expect(parseFeedUrl(' webcal://example.com/cal.ics ')).toEqual({
			ok: true,
			value: 'https://example.com/cal.ics'
		});
		expect(parseFeedUrl('WEBCALS://example.com/a?b=1#x')).toEqual({
			ok: true,
			value: 'https://example.com/a?b=1'
		});
		expect(parseFeedUrl('http://example.com/c.ics')).toMatchObject({ ok: true });
	});
	test('rejects empty, other schemes, credentials and junk', () => {
		expect(parseFeedUrl('')).toEqual({ ok: false, error: 'calendarUrlRequired' });
		expect(parseFeedUrl(null)).toEqual({ ok: false, error: 'calendarUrlInvalid' });
		for (const bad of [
			'file:///etc/passwd',
			'ftp://example.com/a.ics',
			'https://user:pw@example.com/a.ics',
			'not a url',
			`https://example.com/${'a'.repeat(2100)}`
		])
			expect(parseFeedUrl(bad)).toEqual({ ok: false, error: 'calendarUrlInvalid' });
	});
});

describe('names and colours', () => {
	test('names are trimmed and bounded', () => {
		expect(parseCalendarName('  Uni   timetable ')).toEqual({ ok: true, value: 'Uni timetable' });
		expect(parseCalendarName('  ')).toEqual({ ok: false, error: 'calendarNameRequired' });
		expect(parseCalendarName('x'.repeat(CALENDAR_NAME_MAX + 1))).toEqual({
			ok: false,
			error: 'calendarNameTooLong'
		});
	});
	test('the default name is the feed name or the host', () => {
		expect(defaultCalendarName(' Stundenplan ', 'https://a.example/x.ics')).toBe('Stundenplan');
		expect(defaultCalendarName(null, 'https://a.example/x.ics')).toBe('a.example');
		expect([...defaultCalendarName('y'.repeat(99), 'https://a.example')]).toHaveLength(
			CALENDAR_NAME_MAX
		);
	});
	test('colours are quest colour keys', () => {
		expect(parseCalendarColor('teal')).toEqual({ ok: true, value: 'teal' });
		expect(parseCalendarColor('#fff')).toEqual({ ok: false, error: 'calendarColorInvalid' });
	});
});

describe('isPrivateAddress', () => {
	test('IPv4', () => {
		for (const ip of [
			'127.0.0.1',
			'10.1.2.3',
			'172.16.0.1',
			'172.31.255.255',
			'192.168.1.10',
			'169.254.169.254',
			'100.64.0.1',
			'0.0.0.0',
			'224.0.0.1',
			'255.255.255.255'
		])
			expect(isPrivateAddress(ip)).toBe(true);
		for (const ip of ['8.8.8.8', '172.32.0.1', '93.184.216.34', '100.128.0.1'])
			expect(isPrivateAddress(ip)).toBe(false);
	});
	test('IPv6, also mapped IPv4', () => {
		for (const ip of [
			'::1',
			'::',
			'[::1]',
			'fe80::1%eth0',
			'fd12:3456::1',
			'ff02::1',
			'::ffff:127.0.0.1',
			'::ffff:7f00:1',
			'64:ff9b::a00:1',
			'2001:db8::1',
			'garbage'
		])
			expect(isPrivateAddress(ip)).toBe(true);
		for (const ip of ['2606:4700:4700::1111', '2a00:1450:4001:82b::200e', '::ffff:8.8.8.8'])
			expect(isPrivateAddress(ip)).toBe(false);
	});
});

test('coversDay: endDay is exclusive', () => {
	const ev = { startDay: '2026-11-30', endDay: '2026-12-02' };
	expect(
		['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'].map((d) => coversDay(ev, d))
	).toEqual([false, true, true, false]);
});
