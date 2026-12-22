/**
 * Subscribed calendars (ICS feeds, #46): data access and the guarded fetch. Pure rules live
 * in `#lib/calendar-feeds.ts`, parsing and recurrence in `#lib/ics.ts`.
 *
 * The fetch is an SSRF surface (the server requests a URL a device typed), so every hop is
 * checked: http(s) only, redirects followed by hand (at most {@link MAX_REDIRECTS}, each one
 * re-checked), every address the host resolves to must be public unless
 * `LIBE_CALENDAR_ALLOW_PRIVATE` is set and the connection goes only to a checked address
 * (`safeFetch`, `server/outbound.ts`), a timeout and a size cap. The last good copy stays in
 * the row, so a feed that is briefly down keeps showing its events.
 */
import { isDeepStrictEqual } from 'node:util';
import { asc, eq, sql } from 'drizzle-orm';
import { LIBE_CALENDAR_ALLOW_PRIVATE } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { safeFetch } from '#lib/server/outbound.ts';
import { calendarFeeds } from '#lib/server/db/schema.ts';
import {
	CALENDAR_FEEDS_MAX,
	CALENDAR_TTL_MS,
	defaultCalendarName,
	parseFeedUrl,
	type FeedEvent
} from '#lib/calendar-feeds.ts';
import { ICS_MAX_BYTES, expandEvents, parseIcs, type IcsEvent } from '#lib/ics.ts';
import type { ISODay } from '#lib/dates.ts';
import type { QuestColor } from '#lib/quest-colors.ts';
import type { ErrorCode } from '#lib/i18n/index.ts';
import { jobFailed, jobOk } from '#lib/server/job-health.ts';
import { publishFeeds } from '#lib/server/timer-hub.ts';

const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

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

/** Fetches and parses a feed (a normalised URL from `parseFeedUrl`). */
export async function fetchFeed(url: string): Promise<FetchResult> {
	let current = new URL(url);
	const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
	try {
		for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
			if (current.protocol !== 'https:' && current.protocol !== 'http:')
				return { ok: false, error: 'calendarUrlInvalid' };
			// Resolved, checked and connected in one step (see `safeFetch`: no second DNS lookup).
			const res = await safeFetch(
				current,
				{ headers: { accept: 'text/calendar, text/plain;q=0.9, */*;q=0.5', 'user-agent': 'libe' } },
				{ allowPrivate: LIBE_CALENDAR_ALLOW_PRIVATE, signal, maxBytes: ICS_MAX_BYTES }
			);
			if (!res.ok)
				return {
					ok: false,
					error: res.error === 'private' ? 'calendarUrlPrivate' : 'calendarUnreachable'
				};
			const location = res.headers.location;
			if (res.status >= 300 && res.status < 400 && location) {
				current = new URL(location, current);
				continue;
			}
			if (res.status < 200 || res.status >= 300) return { ok: false, error: 'calendarHttpError' };
			if (res.tooLarge) return { ok: false, error: 'calendarTooLarge' };
			const body = new TextDecoder('utf-8').decode(res.body);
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

/**
 * Fetches a feed again and stores the result; returns the error code, or null on success. Open
 * pages hear about it when the events are others than before (hosts stamp every download, so the
 * text alone says nothing).
 */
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
		const before = parsed.get(id)?.events;
		parsed.set(id, { syncedAt: now.getTime(), events: fetched.events });
		if (!before || !isDeepStrictEqual(before, fetched.events)) publishFeeds();
		return null;
	})()
		.then((result) => {
			jobOk('calendars');
			return result;
		})
		.catch((err): ErrorCode => {
			jobFailed('calendars', err, 'calendar refresh failed');
			return 'calendarUnreachable';
		})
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
 * Events of the shown subscriptions that overlap the days `from`‥`to` in `timeZone`, from the
 * stored copies: a page never waits for somebody else's server. Stale feeds (last attempt older
 * than {@link CALENDAR_TTL_MS}) are fetched again in the background; if that brings other events,
 * open pages get them through the live stream (`publishFeeds`).
 */
export async function listFeedEvents(
	from: ISODay,
	to: ISODay,
	timeZone?: string,
	now = Date.now()
): Promise<FeedEvent[]> {
	const feeds = (await listFeeds()).filter((f) => f.enabled);
	if (feeds.length === 0) return [];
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
	// After reading the stored copies, so that `refreshFeed` can compare with them.
	for (const f of feeds)
		if (!f.checkedAt || now - f.checkedAt.getTime() >= CALENDAR_TTL_MS)
			void refreshFeed(f.id, f.url);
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
