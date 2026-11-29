/**
 * Recurring tasks — pure rules (client-safe, no DB imports).
 *
 * A series (`task_series`) stores an iCalendar RRULE subset plus its start day (DTSTART):
 *   FREQ=DAILY|WEEKLY|MONTHLY, optional INTERVAL=n (1‥99), WEEKLY with optional BYDAY=MO,…,SU,
 *   MONTHLY with optional BYMONTHDAY=1‥31.
 * Missing BYDAY / BYMONTHDAY default to the start day's weekday / day of month (RFC 5545). The
 * start day is always the first occurrence (the day the task was added on); a month without
 * the BYMONTHDAY (the 31st in April) has no occurrence that month. Weeks start on Monday.
 *
 * The UI offers presets only (`REPEAT_PRESETS`); the parser accepts the whole subset so a rule
 * written elsewhere still works. Occurrences are made into ordinary task rows by
 * `ensureOccurrences` (`server/recurrence.ts`), never for days before today.
 */
import { addDays, daysBetween, isISODay, startOfWeek, weekdayIndex } from '#lib/dates.ts';

export type Frequency = 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface Recurrence {
	freq: Frequency;
	/** Every n-th day/week/month (≥ 1). */
	interval: number;
	/** WEEKLY: weekdays 0 = Monday … 6 = Sunday (sorted, distinct); empty = the start's weekday. */
	byDay: number[];
	/** MONTHLY: day of the month 1‥31; null = the start's day of month. */
	byMonthDay: number | null;
}

/** What the add row's repeat picker offers; `none` = a one-off task. */
export const REPEAT_PRESETS = ['none', 'daily', 'weekdays', 'weekly', 'monthly'] as const;
export type RepeatPreset = (typeof REPEAT_PRESETS)[number];

/** Longest range one `occurrencesBetween` call walks (a guard; pages ask for a week). */
export const MAX_RANGE_DAYS = 400;
const MAX_INTERVAL = 99;

const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;

export function parseRepeatPreset(raw: unknown): RepeatPreset | null {
	if (raw === null || raw === undefined || raw === '') return 'none';
	return (REPEAT_PRESETS as readonly unknown[]).includes(raw) ? (raw as RepeatPreset) : null;
}

/** Parse the RRULE subset above; anything else (unknown parts, bad values) is null. */
export function parseRule(rule: string): Recurrence | null {
	const parts = new Map<string, string>();
	for (const part of rule.trim().split(';')) {
		const [key, value, ...rest] = part.split('=');
		if (!key || value === undefined || rest.length > 0 || parts.has(key)) return null;
		parts.set(key.toUpperCase(), value.toUpperCase());
	}
	const freq = parts.get('FREQ');
	if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY') return null;
	for (const key of parts.keys())
		if (!['FREQ', 'INTERVAL', 'BYDAY', 'BYMONTHDAY'].includes(key)) return null;

	let interval = 1;
	const rawInterval = parts.get('INTERVAL');
	if (rawInterval !== undefined) {
		if (!/^\d{1,2}$/.test(rawInterval)) return null;
		interval = Number(rawInterval);
		if (interval < 1 || interval > MAX_INTERVAL) return null;
	}

	let byDay: number[] = [];
	const rawByDay = parts.get('BYDAY');
	if (rawByDay !== undefined) {
		if (freq !== 'WEEKLY') return null;
		const days = rawByDay.split(',').map((d) => WEEKDAYS.indexOf(d as (typeof WEEKDAYS)[number]));
		if (days.some((d) => d < 0)) return null;
		byDay = [...new Set(days)].sort((a, b) => a - b);
	}

	let byMonthDay: number | null = null;
	const rawMonthDay = parts.get('BYMONTHDAY');
	if (rawMonthDay !== undefined) {
		if (freq !== 'MONTHLY' || !/^\d{1,2}$/.test(rawMonthDay)) return null;
		byMonthDay = Number(rawMonthDay);
		if (byMonthDay < 1 || byMonthDay > 31) return null;
	}
	return { freq, interval, byDay, byMonthDay };
}

/** The canonical RRULE string of a recurrence (`parseRule(formatRule(r))` equals `r`). */
export function formatRule(r: Recurrence): string {
	const parts = [`FREQ=${r.freq}`];
	if (r.interval !== 1) parts.push(`INTERVAL=${r.interval}`);
	if (r.freq === 'WEEKLY' && r.byDay.length > 0)
		parts.push(`BYDAY=${r.byDay.map((d) => WEEKDAYS[d]).join(',')}`);
	if (r.freq === 'MONTHLY' && r.byMonthDay !== null) parts.push(`BYMONTHDAY=${r.byMonthDay}`);
	return parts.join(';');
}

/** The rule a preset stands for, anchored on the series' start day; `none` → null. */
export function presetRule(preset: RepeatPreset, startDay: string): string | null {
	switch (preset) {
		case 'none':
			return null;
		case 'daily':
			return formatRule({ freq: 'DAILY', interval: 1, byDay: [], byMonthDay: null });
		case 'weekdays':
			return formatRule({ freq: 'WEEKLY', interval: 1, byDay: [0, 1, 2, 3, 4], byMonthDay: null });
		case 'weekly':
			return formatRule({
				freq: 'WEEKLY',
				interval: 1,
				byDay: [weekdayIndex(startDay)],
				byMonthDay: null
			});
		case 'monthly':
			return formatRule({
				freq: 'MONTHLY',
				interval: 1,
				byDay: [],
				byMonthDay: Number(startDay.slice(8, 10))
			});
	}
}

/** Which preset a stored rule is (labels, the repeat icon's text); `custom` for anything else. */
export function rulePreset(
	rule: string,
	startDay: string
): Exclude<RepeatPreset, 'none'> | 'custom' {
	const r = parseRule(rule);
	if (!r || r.interval !== 1) return 'custom';
	if (r.freq === 'DAILY') return 'daily';
	if (r.freq === 'MONTHLY')
		return (r.byMonthDay ?? Number(startDay.slice(8, 10))) === Number(startDay.slice(8, 10))
			? 'monthly'
			: 'custom';
	const days = r.byDay.length > 0 ? r.byDay : [weekdayIndex(startDay)];
	if (days.join() === '0,1,2,3,4') return 'weekdays';
	return days.length === 1 && days[0] === weekdayIndex(startDay) ? 'weekly' : 'custom';
}

function monthIndex(day: string): number {
	return Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
}

/** Whether `day` is an occurrence of `r` for a series starting on `startDay`. */
export function isOccurrence(r: Recurrence, startDay: string, day: string): boolean {
	if (day < startDay) return false;
	if (day === startDay) return true;
	switch (r.freq) {
		case 'DAILY':
			return daysBetween(startDay, day) % r.interval === 0;
		case 'WEEKLY': {
			const days = r.byDay.length > 0 ? r.byDay : [weekdayIndex(startDay)];
			if (!days.includes(weekdayIndex(day))) return false;
			const weeks = daysBetween(startOfWeek(startDay), startOfWeek(day)) / 7;
			return weeks % r.interval === 0;
		}
		case 'MONTHLY': {
			const dom = r.byMonthDay ?? Number(startDay.slice(8, 10));
			if (Number(day.slice(8, 10)) !== dom) return false;
			return (monthIndex(day) - monthIndex(startDay)) % r.interval === 0;
		}
	}
}

export interface SeriesSpan {
	recurrenceRule: string;
	startDay: string;
	/** Last day with an occurrence; null = open-ended. */
	endDay: string | null;
	/** Deleted occurrences. */
	skippedDays: readonly string[];
}

/**
 * The series' occurrence days within `from‥to` (inclusive, ascending), without skipped days,
 * nothing after `endDay`. An unparsable rule, a bad range or one longer than `MAX_RANGE_DAYS`
 * yields none.
 */
export function occurrencesBetween(series: SeriesSpan, from: string, to: string): string[] {
	const r = parseRule(series.recurrenceRule);
	if (!r || !isISODay(from) || !isISODay(to) || to < from) return [];
	if (daysBetween(from, to) > MAX_RANGE_DAYS) return [];
	const first = from < series.startDay ? series.startDay : from;
	const last = series.endDay !== null && series.endDay < to ? series.endDay : to;
	const skipped = new Set(series.skippedDays);
	const out: string[] = [];
	for (let day = first; day <= last; day = addDays(day, 1)) {
		if (!skipped.has(day) && isOccurrence(r, series.startDay, day)) out.push(day);
	}
	return out;
}
