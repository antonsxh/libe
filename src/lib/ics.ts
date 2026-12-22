/**
 * iCalendar (RFC 5545) feeds — pure, client-safe, no dependency (#46).
 *
 * `parseIcs` reads the `VEVENT`s of a feed (line unfolding, parameters, text escapes, dates in
 * UTC, with a `TZID` or floating); `expandEvents` lists the occurrences that overlap a range
 * of days. Recurrence covers what calendars actually publish (class schedules, Google,
 * Outlook, iCloud, Nextcloud): `RRULE` with FREQ DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, COUNT,
 * UNTIL, BYDAY (with ordinals), BYMONTHDAY, BYMONTH, BYSETPOS; `RDATE`, `EXDATE` and moved or
 * cancelled occurrences (`RECURRENCE-ID`). Other rule parts are ignored (the occurrence keeps
 * DTSTART's time). Repeats are expanded in the event's own zone, so a weekly 08:15 class stays
 * at 08:15 across DST.
 */
import { addDays, daysBetween, startOfWeek, weekdayIndex, type ISODay } from '#lib/dates.ts';
import { wallTimeToDate } from '#lib/manual-log.ts';

/** A date (all-day) or a date-time value. `zone`: IANA name, `UTC`, or undefined = floating. */
export type IcsDate =
	| { kind: 'date'; day: ISODay }
	| { kind: 'time'; day: ISODay; min: number; zone: string | undefined };

export type Freq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export interface RRule {
	freq: Freq;
	interval: number;
	count?: number;
	until?: IcsDate;
	/** `n` = 0: every such weekday; otherwise the n-th (negative: from the end). wd 0 = Monday. */
	byDay?: Array<{ n: number; wd: number }>;
	byMonthDay?: number[];
	/** 1‥12 */
	byMonth?: number[];
	bySetPos?: number[];
}

export interface IcsEvent {
	uid: string;
	summary: string;
	location: string | null;
	start: IcsDate;
	/** Exclusive end (DTEND, or DTSTART + DURATION; all-day default: one day). */
	end: IcsDate | null;
	/** DURATION in ms (timed) — used when there is no DTEND. */
	durationMs: number | null;
	/** DURATION's whole days (all-day events). */
	durationDays: number | null;
	rrule: RRule | null;
	rdates: IcsDate[];
	exdates: IcsDate[];
	/** Set on an override of one occurrence of a series (same UID). */
	recurrenceId: IcsDate | null;
	cancelled: boolean;
}

export interface IcsCalendar {
	/** `X-WR-CALNAME`, if the feed names itself. */
	name: string | null;
	/** `X-WR-TIMEZONE`: the zone of floating times. */
	zone: string | null;
	events: IcsEvent[];
}

/** Feeds larger than this are refused (bytes of text). */
export const ICS_MAX_BYTES = 5 * 1024 * 1024;
const MAX_EVENTS = 20_000;
/** Safety cap of rule periods walked per event and of occurrences per expansion. */
const MAX_PERIODS = 20_000;
const MAX_OCCURRENCES = 5_000;
/** The same instant's dates in two zones lie at most two days apart (UTC−12 … UTC+14). */
const ZONE_SLACK_DAYS = 3;

/* ── Lines ──────────────────────────────────────────────────────────────── */

interface Prop {
	name: string;
	params: Record<string, string>;
	value: string;
}

/** Unfolds continuation lines (a leading space or tab) and splits into content lines. */
export function unfold(text: string): string[] {
	const out: string[] = [];
	for (const raw of text.replace(/^﻿/, '').split(/\r\n|\n|\r/)) {
		if ((raw.startsWith(' ') || raw.startsWith('\t')) && out.length > 0)
			out[out.length - 1] += raw.slice(1);
		else if (raw.length > 0) out.push(raw);
	}
	return out;
}

/** `NAME;P1=a;P2="b:c":value` → name (upper case), params, raw value. */
export function parseLine(line: string): Prop | null {
	let i = 0;
	let quoted = false;
	const parts: string[] = [];
	let cur = '';
	for (; i < line.length; i++) {
		const c = line[i];
		if (c === '"') quoted = !quoted;
		else if (!quoted && (c === ';' || c === ':')) {
			parts.push(cur);
			cur = '';
			if (c === ':') break;
			continue;
		}
		cur += c;
	}
	if (i >= line.length) return null;
	const [name, ...rawParams] = parts;
	if (!name) return null;
	const params: Record<string, string> = {};
	for (const p of rawParams) {
		const eq = p.indexOf('=');
		if (eq <= 0) continue;
		params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
	}
	return { name: name.toUpperCase(), params, value: line.slice(i + 1) };
}

/** TEXT value: `\n`, `\,`, `\;`, `\\`. */
export function unescapeText(value: string): string {
	return value.replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

/* ── Time zones ─────────────────────────────────────────────────────────── */

/** Common Windows zone names (Outlook / Exchange feeds) → IANA. */
const WINDOWS_ZONES: Record<string, string> = {
	'W. Europe Standard Time': 'Europe/Berlin',
	'Central Europe Standard Time': 'Europe/Budapest',
	'Central European Standard Time': 'Europe/Warsaw',
	'Romance Standard Time': 'Europe/Paris',
	'GMT Standard Time': 'Europe/London',
	'Greenwich Standard Time': 'Atlantic/Reykjavik',
	'E. Europe Standard Time': 'Europe/Chisinau',
	'FLE Standard Time': 'Europe/Kyiv',
	'GTB Standard Time': 'Europe/Bucharest',
	'Russian Standard Time': 'Europe/Moscow',
	'Turkey Standard Time': 'Europe/Istanbul',
	'Eastern Standard Time': 'America/New_York',
	'Central Standard Time': 'America/Chicago',
	'Mountain Standard Time': 'America/Denver',
	'Pacific Standard Time': 'America/Los_Angeles',
	'India Standard Time': 'Asia/Kolkata',
	'China Standard Time': 'Asia/Shanghai',
	'Tokyo Standard Time': 'Asia/Tokyo',
	'AUS Eastern Standard Time': 'Australia/Sydney',
	UTC: 'UTC',
	'Coordinated Universal Time': 'UTC'
};

const zoneCache = new Map<string, string | undefined>();
function validZone(zone: string): boolean {
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: zone });
		return true;
	} catch {
		return false;
	}
}

/**
 * The IANA zone of a `TZID`: the name itself, a known Windows name, or the IANA tail of a
 * prefixed id (`/mozilla.org/20050126_1/Europe/Berlin`). Unknown → undefined (floating).
 */
export function resolveZone(tzid: string | undefined): string | undefined {
	if (!tzid) return undefined;
	const id = tzid.trim();
	if (zoneCache.has(id)) return zoneCache.get(id);
	let zone: string | undefined;
	if (/^(utc|gmt|z)$/i.test(id)) zone = 'UTC';
	else if (WINDOWS_ZONES[id]) zone = WINDOWS_ZONES[id];
	else if (validZone(id)) zone = id;
	else {
		const segs = id.split('/').filter(Boolean);
		for (const n of [3, 2]) {
			const tail = segs.slice(-n).join('/');
			if (segs.length >= n && validZone(tail)) {
				zone = tail;
				break;
			}
		}
	}
	zoneCache.set(id, zone);
	return zone;
}

/* ── Values ─────────────────────────────────────────────────────────────── */

/** `20261130`, `20261130T081500`, `20261130T081500Z`; `VALUE=DATE` or the form decides. */
export function parseIcsDate(value: string, params: Record<string, string> = {}): IcsDate | null {
	const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
	if (!m) return null;
	const [, y, mo, d, hh, mm, , z] = m;
	const day = `${y}-${mo}-${d}`;
	if (Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31) return null;
	if (hh === undefined || params.VALUE === 'DATE') return { kind: 'date', day };
	const min = Number(hh) * 60 + Number(mm);
	if (min >= 1440) return null;
	return { kind: 'time', day, min, zone: z ? 'UTC' : resolveZone(params.TZID) };
}

/** `[+-]P1W`, `PT1H30M`, `P1DT2H` → whole days + the time part in ms. */
export function parseDuration(value: string): { days: number; ms: number } | null {
	const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
		value.trim()
	);
	if (!m || value.trim() === 'P' || /T$/.test(value.trim())) return null;
	const sign = m[1] === '-' ? -1 : 1;
	const n = (i: number) => Number(m[i] ?? 0);
	return {
		days: sign * (n(2) * 7 + n(3)),
		ms: sign * ((n(4) * 60 + n(5)) * 60 + n(6)) * 1000
	};
}

const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const FREQS: readonly Freq[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];

function intList(v: string, min: number, max: number): number[] | undefined {
	const list = v
		.split(',')
		.map((s) => Number(s.trim()))
		.filter((n) => Number.isInteger(n) && n !== 0 && Math.abs(n) >= min && Math.abs(n) <= max);
	return list.length ? list : undefined;
}

/** The supported subset of an RRULE value; null for an unknown FREQ. */
export function parseRRule(value: string, zone?: string): RRule | null {
	const parts = new Map<string, string>();
	for (const p of value.split(';')) {
		const eq = p.indexOf('=');
		if (eq > 0) parts.set(p.slice(0, eq).toUpperCase(), p.slice(eq + 1).toUpperCase());
	}
	const freq = parts.get('FREQ') as Freq | undefined;
	if (!freq || !FREQS.includes(freq)) return null;
	const rule: RRule = { freq, interval: 1 };
	const interval = Number(parts.get('INTERVAL'));
	if (Number.isInteger(interval) && interval > 0) rule.interval = interval;
	const count = Number(parts.get('COUNT'));
	if (Number.isInteger(count) && count > 0) rule.count = count;
	const until = parts.get('UNTIL');
	if (until) rule.until = parseIcsDate(until, zone ? { TZID: zone } : {}) ?? undefined;
	const byDay = parts.get('BYDAY');
	if (byDay) {
		const list = byDay
			.split(',')
			.map((s) => /^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/.exec(s.trim()))
			.filter((m): m is RegExpExecArray => !!m)
			.map((m) => ({ n: Number(m[1] ?? 0), wd: WEEKDAYS.indexOf(m[2]) }));
		if (list.length) rule.byDay = list;
	}
	const byMonthDay = parts.get('BYMONTHDAY');
	if (byMonthDay) rule.byMonthDay = intList(byMonthDay, 1, 31);
	const byMonth = parts.get('BYMONTH');
	if (byMonth) rule.byMonth = intList(byMonth, 1, 12)?.filter((n) => n > 0);
	const bySetPos = parts.get('BYSETPOS');
	if (bySetPos) rule.bySetPos = intList(bySetPos, 1, 366);
	return rule;
}

function dateList(prop: Prop): IcsDate[] {
	return prop.value
		.split(',')
		.map((v) => parseIcsDate(v, prop.params))
		.filter((d): d is IcsDate => d !== null);
}

/* ── Parsing ────────────────────────────────────────────────────────────── */

/** The events of a feed. Malformed events (no usable DTSTART) are skipped. */
export function parseIcs(text: string): IcsCalendar {
	const cal: IcsCalendar = { name: null, zone: null, events: [] };
	const stack: string[] = [];
	let props: Prop[] | null = null;
	for (const line of unfold(text)) {
		const prop = parseLine(line);
		if (!prop) continue;
		if (prop.name === 'BEGIN') {
			const comp = prop.value.trim().toUpperCase();
			stack.push(comp);
			if (comp === 'VEVENT' && stack.length === 2 && stack[0] === 'VCALENDAR') props = [];
			continue;
		}
		if (prop.name === 'END') {
			const comp = stack.pop();
			if (comp === 'VEVENT' && props) {
				const ev = toEvent(props, cal.events.length);
				if (ev && cal.events.length < MAX_EVENTS) cal.events.push(ev);
				props = null;
			}
			continue;
		}
		if (stack.length === 1 && stack[0] === 'VCALENDAR') {
			if (prop.name === 'X-WR-CALNAME') cal.name = unescapeText(prop.value).trim() || null;
			if (prop.name === 'X-WR-TIMEZONE') cal.zone = resolveZone(prop.value) ?? null;
		} else if (props && stack.length === 2) props.push(prop);
	}
	// Floating times follow the feed's own zone when it names one.
	if (cal.zone) for (const ev of cal.events) applyFloatingZone(ev, cal.zone);
	return cal;
}

function applyFloatingZone(ev: IcsEvent, zone: string) {
	const fix = (d: IcsDate | null) => {
		if (d && d.kind === 'time' && d.zone === undefined) d.zone = zone;
	};
	fix(ev.start);
	fix(ev.end);
	fix(ev.recurrenceId);
	if (ev.rrule?.until) fix(ev.rrule.until);
	ev.rdates.forEach(fix);
	ev.exdates.forEach(fix);
}

function toEvent(props: Prop[], index: number): IcsEvent | null {
	const get = (name: string) => props.find((p) => p.name === name);
	const dtstart = get('DTSTART');
	const start = dtstart ? parseIcsDate(dtstart.value, dtstart.params) : null;
	if (!start) return null;
	const dtend = get('DTEND');
	let end = dtend ? parseIcsDate(dtend.value, dtend.params) : null;
	if (end && end.kind !== start.kind) end = null;
	const duration = get('DURATION');
	const dur = duration ? parseDuration(duration.value) : null;
	const rrule = get('RRULE');
	const recurrenceId = get('RECURRENCE-ID');
	const zone = start.kind === 'time' ? start.zone : undefined;
	return {
		uid: get('UID')?.value.trim() || `event-${index}`,
		summary: unescapeText(get('SUMMARY')?.value ?? '').trim(),
		location: unescapeText(get('LOCATION')?.value ?? '').trim() || null,
		start,
		end,
		durationMs: dur && start.kind === 'time' ? dur.days * 86_400_000 + dur.ms : null,
		durationDays: dur && start.kind === 'date' ? dur.days : null,
		rrule: rrule ? parseRRule(rrule.value, zone) : null,
		rdates: props.filter((p) => p.name === 'RDATE').flatMap(dateList),
		exdates: props.filter((p) => p.name === 'EXDATE').flatMap(dateList),
		recurrenceId: recurrenceId ? parseIcsDate(recurrenceId.value, recurrenceId.params) : null,
		cancelled: get('STATUS')?.value.trim().toUpperCase() === 'CANCELLED'
	};
}

/* ── Expansion ──────────────────────────────────────────────────────────── */

/** One occurrence in a range. Timed: instants (ms); all-day: days, `endDay` exclusive. */
export type IcsOccurrence = {
	/** Stable per occurrence: `uid` + its original start. */
	key: string;
	uid: string;
	title: string;
	location: string | null;
} & (
	{ allDay: false; start: number; end: number } | { allDay: true; startDay: ISODay; endDay: ISODay }
);

/** The instant of a date-time value (floating → `fallbackZone`). */
export function instantOf(d: Extract<IcsDate, { kind: 'time' }>, fallbackZone?: string): number {
	return wallTimeToDate(d.day, d.min, d.zone ?? fallbackZone).getTime();
}

/** A comparable key: the instant for date-times, the day for dates. */
function dateKey(d: IcsDate, fallbackZone?: string): string {
	return d.kind === 'date' ? d.day : String(instantOf(d, fallbackZone));
}

function daysInMonth(y: number, m: number): number {
	return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
const iso = (y: number, m: number, d: number) =>
	`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Days of month `m` (1‥12) of year `y` that the rule's BYDAY / BYMONTHDAY pick. */
function monthDays(y: number, m: number, rule: RRule, defaultDom: number): number[] {
	const len = daysInMonth(y, m);
	const firstWd = weekdayIndex(iso(y, m, 1));
	let fromDom: number[] | null = null;
	if (rule.byMonthDay)
		fromDom = rule.byMonthDay
			.map((n) => (n > 0 ? n : len + n + 1))
			.filter((n) => n >= 1 && n <= len);
	let fromDay: number[] | null = null;
	if (rule.byDay) {
		fromDay = [];
		for (const { n, wd } of rule.byDay) {
			const first = 1 + ((wd - firstWd + 7) % 7);
			const all: number[] = [];
			for (let d = first; d <= len; d += 7) all.push(d);
			if (n === 0) fromDay.push(...all);
			else {
				const pick = n > 0 ? all[n - 1] : all[all.length + n];
				if (pick !== undefined) fromDay.push(pick);
			}
		}
	}
	let days: number[];
	if (fromDom && fromDay) days = fromDom.filter((d) => fromDay.includes(d));
	else days = fromDom ?? fromDay ?? (defaultDom <= len ? [defaultDom] : []);
	return [...new Set(days)].sort((a, b) => a - b);
}

function applySetPos(days: ISODay[], setPos: number[] | undefined): ISODay[] {
	if (!setPos) return days;
	const out = setPos
		.map((n) => (n > 0 ? days[n - 1] : days[days.length + n]))
		.filter((d): d is ISODay => d !== undefined);
	return [...new Set(out)].sort();
}

const monthOf = (day: ISODay) => Number(day.slice(5, 7));

/** The candidate days of rule period `k` (sorted). */
function periodDays(rule: RRule, startDay: ISODay, k: number): ISODay[] {
	const [sy, sm, sd] = startDay.split('-').map(Number);
	const step = k * rule.interval;
	let days: ISODay[] = [];
	switch (rule.freq) {
		case 'DAILY': {
			const day = addDays(startDay, step);
			const ok =
				(!rule.byMonth || rule.byMonth.includes(monthOf(day))) &&
				(!rule.byDay || rule.byDay.some((b) => b.wd === weekdayIndex(day))) &&
				(!rule.byMonthDay ||
					monthDays(
						Number(day.slice(0, 4)),
						monthOf(day),
						{ ...rule, byDay: undefined },
						0
					).includes(Number(day.slice(8, 10))));
			days = ok ? [day] : [];
			break;
		}
		case 'WEEKLY': {
			const monday = addDays(startOfWeek(startDay), 7 * step);
			const wds = rule.byDay ? rule.byDay.map((b) => b.wd) : [weekdayIndex(startDay)];
			days = [...new Set(wds)]
				.sort((a, b) => a - b)
				.map((wd) => addDays(monday, wd))
				.filter((d) => !rule.byMonth || rule.byMonth.includes(monthOf(d)));
			break;
		}
		case 'MONTHLY': {
			const idx = sy * 12 + (sm - 1) + step;
			const y = Math.floor(idx / 12);
			const m = (idx % 12) + 1;
			if (rule.byMonth && !rule.byMonth.includes(m)) break;
			days = monthDays(y, m, rule, sd).map((d) => iso(y, m, d));
			break;
		}
		case 'YEARLY': {
			const y = sy + step;
			for (const m of rule.byMonth ?? [sm]) {
				const pick =
					rule.byDay || rule.byMonthDay
						? monthDays(y, m, rule, sd)
						: sd <= daysInMonth(y, m)
							? [sd]
							: [];
				days.push(...pick.map((d) => iso(y, m, d)));
			}
			days.sort();
			break;
		}
	}
	return applySetPos(days, rule.bySetPos);
}

/** Periods that can be skipped without changing the result (only without COUNT). */
function skipPeriods(rule: RRule, startDay: ISODay, firstNeeded: ISODay): number {
	if (rule.count || firstNeeded <= startDay) return 0;
	const days = daysBetween(startDay, firstNeeded);
	const per =
		// The longest period of each kind, so the skip never overshoots.
		rule.freq === 'DAILY' ? 1 : rule.freq === 'WEEKLY' ? 7 : rule.freq === 'MONTHLY' ? 31 : 366;
	return Math.max(0, Math.floor(days / (per * rule.interval)) - 2);
}

/**
 * Start days (wall dates in the event's zone) of a series from `startDay` until `lastDay`
 * (inclusive), honouring COUNT/UNTIL. DTSTART is always the first occurrence.
 */
export function ruleDays(
	rule: RRule,
	startDay: ISODay,
	lastDay: ISODay,
	opts: { firstNeeded?: ISODay; untilOk?: (day: ISODay) => boolean } = {}
): ISODay[] {
	const out: ISODay[] = [];
	let count = 1;
	if (!opts.firstNeeded || startDay >= opts.firstNeeded) out.push(startDay);
	const first = skipPeriods(rule, startDay, opts.firstNeeded ?? startDay);
	for (let k = first; k < first + MAX_PERIODS; k++) {
		const days = periodDays(rule, startDay, k);
		if (days.length === 0 && rule.freq !== 'DAILY') {
			// An empty period (e.g. the 31st in a short month) — keep going while in range.
			const probe = periodStart(rule, startDay, k);
			if (probe > lastDay) break;
			continue;
		}
		let past = false;
		for (const day of days) {
			if (day <= startDay) continue;
			if (day > lastDay || (opts.untilOk && !opts.untilOk(day))) {
				past = true;
				break;
			}
			if (rule.count && count >= rule.count) return out;
			count++;
			if (!opts.firstNeeded || day >= opts.firstNeeded) out.push(day);
			if (out.length >= MAX_OCCURRENCES) return out;
		}
		if (past) break;
		if (rule.freq === 'DAILY' && periodStart(rule, startDay, k) > lastDay) break;
	}
	return out;
}

function periodStart(rule: RRule, startDay: ISODay, k: number): ISODay {
	const step = k * rule.interval;
	const [sy, sm] = startDay.split('-').map(Number);
	switch (rule.freq) {
		case 'DAILY':
			return addDays(startDay, step);
		case 'WEEKLY':
			return addDays(startOfWeek(startDay), 7 * step);
		case 'MONTHLY': {
			const idx = sy * 12 + (sm - 1) + step;
			return iso(Math.floor(idx / 12), (idx % 12) + 1, 1);
		}
		default:
			return iso(sy + step, 1, 1);
	}
}

/**
 * Occurrences of `events` overlapping the days `from`‥`to` (inclusive) in `timeZone` (the
 * server zone; floating times are read in it too). Sorted by start.
 */
export function expandEvents(
	events: readonly IcsEvent[],
	from: ISODay,
	to: ISODay,
	timeZone?: string
): IcsOccurrence[] {
	const rangeStart = wallTimeToDate(from, 0, timeZone).getTime();
	const rangeEnd = wallTimeToDate(addDays(to, 1), 0, timeZone).getTime();
	// Overrides of single occurrences, by series UID → original start key.
	const overrides = new Map<string, Set<string>>();
	for (const ev of events)
		if (ev.recurrenceId) {
			let set = overrides.get(ev.uid);
			if (!set) overrides.set(ev.uid, (set = new Set()));
			set.add(dateKey(ev.recurrenceId, timeZone));
		}

	const earliest = addDays(from, -ZONE_SLACK_DAYS);
	const latest = addDays(to, ZONE_SLACK_DAYS);
	const out: IcsOccurrence[] = [];
	for (const ev of events) {
		if (ev.cancelled) continue;
		const isSeries = !ev.recurrenceId && (ev.rrule || ev.rdates.length > 0);
		// Most of a feed is past one-off events: drop them by their written days, before any
		// time zone conversion.
		if (!isSeries && (ev.start.day > latest || lastWrittenDay(ev) < earliest)) continue;
		const span = spanOf(ev, timeZone);
		const starts: IcsDate[] = isSeries ? seriesStarts(ev, span, from, to, timeZone) : [ev.start];
		if (starts.length === 0) continue;
		const skip = new Set([
			...ev.exdates.map((d) => dateKey(d, timeZone)),
			...(isSeries ? (overrides.get(ev.uid) ?? []) : [])
		]);
		for (const s of starts) {
			if (out.length >= MAX_OCCURRENCES) break;
			const key = dateKey(s, timeZone);
			if (isSeries && skip.has(key)) continue;
			// A date EXDATE also removes a timed occurrence on that day.
			if (isSeries && s.kind === 'time' && skip.has(s.day)) continue;
			const occ = occurrence(ev, s, span, key, timeZone);
			const inRange = occ.allDay
				? occ.startDay <= to && occ.endDay > from
				: occ.start < rangeEnd && (occ.end > rangeStart || occ.start >= rangeStart);
			if (!inRange) continue;
			out.push(occ);
			if (out.length >= MAX_OCCURRENCES) break;
		}
	}
	return sortOccurrences(out);
}

/** The last day an event's own values name (its zone's wall date; at least the start day). */
function lastWrittenDay(ev: IcsEvent): ISODay {
	const { day } = ev.start;
	if (ev.end) return ev.end.day > day ? ev.end.day : day;
	const days = ev.durationDays ?? Math.ceil((ev.durationMs ?? 0) / 86_400_000);
	return days > 0 ? addDays(day, days) : day;
}

/** All-day occurrences first (by day), then timed ones by start; ties by key. */
function sortOccurrences(list: IcsOccurrence[]): IcsOccurrence[] {
	const cmp = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
	return list.sort((a, b) => {
		if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
		const order =
			a.allDay && b.allDay
				? cmp(a.startDay, b.startDay)
				: !a.allDay && !b.allDay
					? a.start - b.start || a.end - b.end
					: 0;
		return order || cmp(a.key, b.key);
	});
}

/** Length of the event in whole days (all-day) or ms (timed). */
function spanOf(ev: IcsEvent, fallbackZone?: string): number {
	if (ev.start.kind === 'date') {
		if (ev.end?.kind === 'date') return Math.max(1, daysBetween(ev.start.day, ev.end.day));
		return Math.max(1, ev.durationDays ?? 1);
	}
	if (ev.end?.kind === 'time')
		return Math.max(0, instantOf(ev.end, fallbackZone) - instantOf(ev.start, fallbackZone));
	return Math.max(0, ev.durationMs ?? 0);
}

/** Start dates of a series that can overlap `from`‥`to`; `span`: its {@link spanOf}. */
function seriesStarts(
	ev: IcsEvent,
	span: number,
	from: ISODay,
	to: ISODay,
	timeZone?: string
): IcsDate[] {
	const start = ev.start;
	// Look back far enough to catch occurrences that started earlier and still run.
	const spanDays = start.kind === 'date' ? span : Math.ceil(span / 86_400_000) + 1;
	const firstNeeded = addDays(from, -spanDays - 1);
	const lastDay = addDays(to, 1);
	const until = ev.rrule?.until;
	const untilOk = until
		? (day: ISODay) => {
				if (until.kind === 'date' || start.kind === 'date') return day <= until.day;
				const at = { ...start, day } as typeof start;
				return instantOf(at, timeZone) <= instantOf(until, timeZone);
			}
		: undefined;
	const days = ev.rrule
		? ruleDays(ev.rrule, start.day, lastDay, { firstNeeded, untilOk })
		: [start.day];
	const starts: IcsDate[] = days.map((day) => ({ ...start, day }));
	for (const r of ev.rdates)
		if (r.kind === start.kind && r.day >= firstNeeded && r.day <= lastDay) starts.push(r);
	return starts;
}

/** The occurrence starting at `s`; `span`: the event's {@link spanOf}, `key`: `s`'s dateKey. */
function occurrence(
	ev: IcsEvent,
	s: IcsDate,
	span: number,
	key: string,
	timeZone?: string
): IcsOccurrence {
	const base = {
		key: `${ev.uid}|${ev.recurrenceId ? dateKey(ev.recurrenceId, timeZone) : key}`,
		uid: ev.uid,
		title: ev.summary,
		location: ev.location
	};
	if (s.kind === 'date')
		return { ...base, allDay: true, startDay: s.day, endDay: addDays(s.day, span) };
	const start = Number(key);
	return { ...base, allDay: false, start, end: start + span };
}
