/**
 * Subscribed calendars (ICS feeds, #46) — pure rules, client-safe. Settings → Calendars adds
 * a feed by its URL; the server fetches it (`server/calendar-feeds.ts`) and the Calendar shows
 * its events beside the logged time. Validation returns `ErrorCode`s; the address checks are
 * the SSRF guard of the fetch (a feed URL must not reach the server's own network).
 */
import { isQuestColor, type QuestColor } from '#lib/quest-colors.ts';
import type { ErrorCode } from '#lib/i18n/index.ts';
import type { ISODay } from '#lib/dates.ts';

export const CALENDAR_NAME_MAX = 60;
export const CALENDAR_URL_MAX = 2048;
/** At most this many subscriptions. */
export const CALENDAR_FEEDS_MAX = 20;
/** A feed older than this is fetched again when the Calendar is opened. */
export const CALENDAR_TTL_MS = 15 * 60_000;
/** The colour a new subscription proposes. */
export const DEFAULT_CALENDAR_COLOR: QuestColor = 'blue';

type Result<T> = { ok: true; value: T } | { ok: false; error: ErrorCode };

/**
 * A feed URL as typed or pasted: `webcal://` / `webcals://` become `https://` (Apple, Google
 * and Outlook hand them out), only http(s), no user:password part, at most
 * {@link CALENDAR_URL_MAX} characters. Returns the normalised URL.
 */
export function parseFeedUrl(raw: unknown): Result<string> {
	if (typeof raw !== 'string') return { ok: false, error: 'calendarUrlInvalid' };
	let value = raw.trim();
	if (!value) return { ok: false, error: 'calendarUrlRequired' };
	if (value.length > CALENDAR_URL_MAX) return { ok: false, error: 'calendarUrlInvalid' };
	value = value.replace(/^webcals?:\/\//i, 'https://');
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return { ok: false, error: 'calendarUrlInvalid' };
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:')
		return { ok: false, error: 'calendarUrlInvalid' };
	if (url.username || url.password || !url.hostname)
		return { ok: false, error: 'calendarUrlInvalid' };
	url.hash = '';
	return { ok: true, value: url.href };
}

/** A subscription's name: trimmed, 1‥{@link CALENDAR_NAME_MAX} characters. */
export function parseCalendarName(raw: unknown): Result<string> {
	const value = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
	if (!value) return { ok: false, error: 'calendarNameRequired' };
	if ([...value].length > CALENDAR_NAME_MAX) return { ok: false, error: 'calendarNameTooLong' };
	return { ok: true, value };
}

export function parseCalendarColor(raw: unknown): Result<QuestColor> {
	return isQuestColor(raw)
		? { ok: true, value: raw }
		: { ok: false, error: 'calendarColorInvalid' };
}

/**
 * The name a new subscription gets when none was typed: the feed's own `X-WR-CALNAME`, else
 * the URL's host — cut to {@link CALENDAR_NAME_MAX}.
 */
export function defaultCalendarName(feedName: string | null, url: string): string {
	const name = feedName?.trim().replace(/\s+/g, ' ') || new URL(url).hostname;
	return [...name].slice(0, CALENDAR_NAME_MAX).join('');
}

/* ── Address checks (SSRF guard) ────────────────────────────────────────── */

function ipv4Parts(ip: string): number[] | null {
	const parts = ip.split('.');
	if (parts.length !== 4) return null;
	const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
	return nums.every((n) => n >= 0 && n <= 255) ? nums : null;
}

function isPrivateV4([a, b]: number[]): boolean {
	return (
		a === 0 ||
		a === 10 ||
		a === 127 ||
		(a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
		(a === 169 && b === 254) || // link-local, cloud metadata
		(a === 172 && b >= 16 && b <= 31) ||
		(a === 192 && b === 168) ||
		(a === 192 && b === 0) ||
		(a === 198 && (b === 18 || b === 19)) ||
		a >= 224 // multicast, reserved, broadcast
	);
}

/** Expands an IPv6 address to its eight 16-bit groups (null if it isn't one). */
function ipv6Groups(ip: string): number[] | null {
	let addr = ip
		.replace(/^\[|\]$/g, '')
		.split('%')[0]
		.toLowerCase();
	// An embedded IPv4 tail (`::ffff:1.2.3.4`).
	const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(addr);
	if (v4) {
		const p = ipv4Parts(v4[1]);
		if (!p) return null;
		addr =
			addr.slice(0, -v4[1].length) +
			`${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`;
	}
	const halves = addr.split('::');
	if (halves.length > 2) return null;
	const head = halves[0] ? halves[0].split(':') : [];
	const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
	const missing = 8 - head.length - tail.length;
	if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
	const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail];
	const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
	return nums.length === 8 && nums.every((n) => !Number.isNaN(n)) ? nums : null;
}

/**
 * Whether an IP address is not on the public internet: loopback, private, link-local, CGNAT,
 * unique-local, multicast, unspecified — also IPv4-mapped/-translated IPv6 forms of those.
 * Anything that doesn't parse counts as private.
 */
export function isPrivateAddress(ip: string): boolean {
	const v4 = ipv4Parts(ip);
	if (v4) return isPrivateV4(v4);
	const g = ipv6Groups(ip);
	if (!g) return true;
	if (g.every((n) => n === 0)) return true; // ::
	if (g.slice(0, 7).every((n) => n === 0) && g[7] === 1) return true; // ::1
	const mapped =
		(g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) || // ::ffff:a.b.c.d
		(g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((n) => n === 0)); // 64:ff9b::/96
	if (mapped) return isPrivateV4([g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff]);
	if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
	if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
	if ((g[0] & 0xff00) === 0xff00) return true; // multicast
	if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
	return false;
}

/* ── What the Calendar shows ────────────────────────────────────────────── */

/** An event of a subscribed calendar in the shown week (serialisable). */
export type FeedEvent = {
	key: string;
	feedId: string;
	/** The subscription's name and colour key. */
	calendar: string;
	color: string;
	title: string;
	location: string | null;
} & (
	{ allDay: false; start: number; end: number } | { allDay: true; startDay: ISODay; endDay: ISODay }
);

/** Whether an all-day event covers `day` (`endDay` is exclusive). */
export function coversDay(ev: { startDay: ISODay; endDay: ISODay }, day: ISODay): boolean {
	return ev.startDay <= day && day < ev.endDay;
}
