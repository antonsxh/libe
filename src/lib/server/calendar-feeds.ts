/**
 * Subscribed calendars (ICS feeds, #46): data access and the guarded fetch. Pure rules live
 * in `#lib/calendar-feeds.ts`, parsing and recurrence in `#lib/ics.ts`.
 *
 * The fetch is an SSRF surface (the server requests a URL a device typed), so every hop is
 * checked: http(s) only, redirects followed by hand (at most {@link MAX_REDIRECTS}, each one
 * re-checked), every address the host resolves to must be public unless
 * `LIBE_CALENDAR_ALLOW_PRIVATE` is set, a timeout and a size cap. The last good copy stays in
 * the row, so a feed that is briefly down keeps showing its events.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { asc, eq, sql } from 'drizzle-orm';
import { LIBE_CALENDAR_ALLOW_PRIVATE } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { calendarFeeds } from '#lib/server/db/schema.ts';
import {
	CALENDAR_FEEDS_MAX,
	CALENDAR_TTL_MS,
	defaultCalendarName,
	isPrivateAddress,
	parseFeedUrl,
	type FeedEvent
} from '#lib/calendar-feeds.ts';
import { ICS_MAX_BYTES, expandEvents, parseIcs, type IcsEvent } from '#lib/ics.ts';
import type { ISODay } from '#lib/dates.ts';
import type { QuestColor } from '#lib/quest-colors.ts';
import type { ErrorCode } from '#lib/i18n/index.ts';

const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;
/** How long the Calendar's load waits for stale feeds before it shows the stored copy. */
const LOAD_WAIT_MS = 1_500;

export interface CalendarFeed {
	id: string;
	name: string;
	url: string;
	color: string;
	enabled: boolean;
	syncedAt: Date | null;
	checkedAt: Date | null;
	error: ErrorCode | null;
}

type FetchResult =
	| { ok: true; body: string; events: IcsEvent[]; name: string | null }
	| { ok: false; error: ErrorCode };

/* ── Fetching ───────────────────────────────────────────────────────────── */

/** Every address of `host` must be public (unless private feeds are allowed). */
async function checkHost(host: string): Promise<ErrorCode | null> {
	if (LIBE_CALENDAR_ALLOW_PRIVATE) return null;
	const bare = host.replace(/^\[|\]$/g, '');
	let addresses: string[];
	if (isIP(bare)) addresses = [bare];
	else {
		try {
			addresses = (await lookup(bare, { all: true, verbatim: true })).map((a) => a.address);
		} catch {
			return 'calendarUnreachable';
		}
	}
	if (addresses.length === 0) return 'calendarUnreachable';
	return addresses.some(isPrivateAddress) ? 'calendarUrlPrivate' : null;
}

/** Reads at most {@link ICS_MAX_BYTES} of a response body as UTF-8 (null if it is larger). */
async function readCapped(res: Response): Promise<string | null> {
	const declared = Number(res.headers.get('content-length'));
	if (declared > ICS_MAX_BYTES) return null;
	if (!res.body) return '';
	const reader = res.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > ICS_MAX_BYTES) {
			await reader.cancel().catch(() => {});
			return null;
		}
		chunks.push(value);
	}
	const all = new Uint8Array(size);
	let at = 0;
	for (const c of chunks) {
		all.set(c, at);
		at += c.byteLength;
	}
	return new TextDecoder('utf-8').decode(all);
}

/** Fetches and parses a feed (a normalised URL from `parseFeedUrl`). */
export async function fetchFeed(url: string): Promise<FetchResult> {
	let current = new URL(url);
	const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
	try {
		for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
			if (current.protocol !== 'https:' && current.protocol !== 'http:')
				return { ok: false, error: 'calendarUrlInvalid' };
			const blocked = await checkHost(current.hostname);
			if (blocked) return { ok: false, error: blocked };
			const res = await fetch(current, {
				redirect: 'manual',
				signal,
				headers: { accept: 'text/calendar, text/plain;q=0.9, */*;q=0.5', 'user-agent': 'libe' }
			});
			if (res.status >= 300 && res.status < 400 && res.headers.has('location')) {
				await res.body?.cancel().catch(() => {});
				current = new URL(res.headers.get('location')!, current);
				continue;
			}
			if (!res.ok) {
				await res.body?.cancel().catch(() => {});
				return { ok: false, error: 'calendarHttpError' };
			}
			const body = await readCapped(res);
			if (body === null) return { ok: false, error: 'calendarTooLarge' };
			if (!/BEGIN:VCALENDAR/i.test(body)) return { ok: false, error: 'calendarNotIcs' };
			const cal = parseIcs(body);
			return { ok: true, body, events: cal.events, name: cal.name };
		}
		return { ok: false, error: 'calendarUnreachable' };
	} catch {
		return { ok: false, error: 'calendarUnreachable' };
	}
}

/* ── Rows ───────────────────────────────────────────────────────────────── */

const listColumns = {
	id: calendarFeeds.id,
	name: calendarFeeds.name,
	url: calendarFeeds.url,
	color: calendarFeeds.color,
	enabled: calendarFeeds.enabled,
	syncedAt: calendarFeeds.syncedAt,
	checkedAt: calendarFeeds.checkedAt,
	error: calendarFeeds.error
};

/** All subscriptions in their order (without the stored feed text). */
export async function listFeeds(): Promise<CalendarFeed[]> {
	const rows = await db
		.select(listColumns)
		.from(calendarFeeds)
		.orderBy(asc(calendarFeeds.order), asc(calendarFeeds.createdAt));
	return rows.map((r) => ({ ...r, error: (r.error as ErrorCode | null) ?? null }));
}

/**
 * Subscribes to a feed: the URL is validated and fetched first — nothing is stored unless it
 * answers with a calendar. A blank `name` takes the feed's own name (or the host).
 */
export async function addFeed(input: {
	url: unknown;
	name: string | null;
	color: QuestColor;
}): Promise<{ ok: true; id: string } | { ok: false; error: ErrorCode }> {
	const url = parseFeedUrl(input.url);
	if (!url.ok) return url;
	const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(calendarFeeds);
	if (n >= CALENDAR_FEEDS_MAX) return { ok: false, error: 'calendarLimit' };
	const fetched = await fetchFeed(url.value);
	if (!fetched.ok) return fetched;
	const now = new Date();
	const [row] = await db
		.insert(calendarFeeds)
		.values({
			name: input.name ?? defaultCalendarName(fetched.name, url.value),
			url: url.value,
			color: input.color,
			order: sql`coalesce((select max(${calendarFeeds.order}) + 1 from ${calendarFeeds}), 0)`,
			body: fetched.body,
			syncedAt: now,
			checkedAt: now
		})
		.returning({ id: calendarFeeds.id });
	parsed.set(row.id, { syncedAt: now.getTime(), events: fetched.events });
	return { ok: true, id: row.id };
}

/** Name, colour and whether the Calendar shows it (already validated). */
export async function updateFeed(
	id: string,
	values: { name: string; color: QuestColor; enabled: boolean }
): Promise<boolean> {
	const rows = await db
		.update(calendarFeeds)
		.set(values)
		.where(eq(calendarFeeds.id, id))
		.returning({ id: calendarFeeds.id });
	return rows.length > 0;
}

export async function deleteFeed(id: string): Promise<boolean> {
	const rows = await db
		.delete(calendarFeeds)
		.where(eq(calendarFeeds.id, id))
		.returning({ id: calendarFeeds.id });
	parsed.delete(id);
	return rows.length > 0;
}

/* ── Refreshing and the Calendar's events ───────────────────────────────── */

/** Parsed events per feed, valid while the row's `synced_at` matches. */
const parsed = new Map<string, { syncedAt: number; events: IcsEvent[] }>();
/** Running refreshes (one per feed at a time). */
const inflight = new Map<string, Promise<ErrorCode | null>>();

/** Fetches a feed again and stores the result; returns the error code, or null on success. */
export function refreshFeed(id: string, url: string): Promise<ErrorCode | null> {
	let run = inflight.get(id);
	if (run) return run;
	run = (async () => {
		const fetched = await fetchFeed(url);
		const now = new Date();
		if (!fetched.ok) {
			await db
				.update(calendarFeeds)
				.set({ checkedAt: now, error: fetched.error })
				.where(eq(calendarFeeds.id, id));
			return fetched.error;
		}
		await db
			.update(calendarFeeds)
			.set({ body: fetched.body, syncedAt: now, checkedAt: now, error: null })
			.where(eq(calendarFeeds.id, id));
		parsed.set(id, { syncedAt: now.getTime(), events: fetched.events });
		return null;
	})()
		.catch((): ErrorCode => 'calendarUnreachable')
		.finally(() => inflight.delete(id));
	inflight.set(id, run);
	return run;
}

/** Fetch a feed now (Settings → "Update now"). False for an unknown id. */
export async function refreshFeedById(
	id: string
): Promise<{ found: false } | { found: true; error: ErrorCode | null }> {
	const [row] = await db
		.select({ url: calendarFeeds.url })
		.from(calendarFeeds)
		.where(eq(calendarFeeds.id, id));
	if (!row) return { found: false };
	return { found: true, error: await refreshFeed(id, row.url) };
}

/**
 * Events of the shown subscriptions that overlap the days `from`‥`to` in `timeZone`. Stale
 * feeds (last attempt older than {@link CALENDAR_TTL_MS}) are fetched again first, waiting at
 * most {@link LOAD_WAIT_MS} — a slow feed shows its stored copy and is fresh next time.
 */
export async function listFeedEvents(
	from: ISODay,
	to: ISODay,
	timeZone?: string,
	now = Date.now()
): Promise<FeedEvent[]> {
	const feeds = (await listFeeds()).filter((f) => f.enabled);
	if (feeds.length === 0) return [];
	const stale = feeds.filter((f) => !f.checkedAt || now - f.checkedAt.getTime() >= CALENDAR_TTL_MS);
	if (stale.length > 0)
		await Promise.race([
			Promise.all(stale.map((f) => refreshFeed(f.id, f.url))),
			new Promise((resolve) => setTimeout(resolve, LOAD_WAIT_MS))
		]);

	const out: FeedEvent[] = [];
	for (const feed of feeds) {
		const events = await feedEvents(feed);
		for (const occ of expandEvents(events, from, to, timeZone)) {
			const base = {
				key: `${feed.id}|${occ.key}`,
				feedId: feed.id,
				calendar: feed.name,
				color: feed.color,
				title: occ.title,
				location: occ.location
			};
			out.push(
				occ.allDay
					? { ...base, allDay: true, startDay: occ.startDay, endDay: occ.endDay }
					: { ...base, allDay: false, start: occ.start, end: occ.end }
			);
		}
	}
	return out;
}

/**
 * The parsed events of a feed's stored copy, cached per `synced_at` (a refresh during this
 * load fills the cache with a newer copy than the listed row).
 */
async function feedEvents(feed: CalendarFeed): Promise<IcsEvent[]> {
	const id = feed.id;
	const cached = parsed.get(id);
	if (cached && cached.syncedAt >= (feed.syncedAt?.getTime() ?? Infinity)) return cached.events;
	const [row] = await db
		.select({ body: calendarFeeds.body, syncedAt: calendarFeeds.syncedAt })
		.from(calendarFeeds)
		.where(eq(calendarFeeds.id, id));
	if (!row?.body || !row.syncedAt) return [];
	const events = parseIcs(row.body).events;
	parsed.set(id, { syncedAt: row.syncedAt.getTime(), events });
	return events;
}
