/**
 * Streak data access: logged minutes per day of every completed session started before today
 * (server `TZ`) → {@link StreakBase}. Bucketing (`loggedMinutesByDay`) has the exact rule of
 * `todayLog()` / `dayWeekMinutes`, so "today counts" on Home and a past streak day agree;
 * today itself comes from `todayLog()` on the client (`pageStreak`), live with the timer.
 *
 * Bounded work: only the last {@link STREAK_WINDOW_DAYS} days of sessions are read and
 * bucketed on every call (`sessions_started_idx`). Everything older enters as the walk's state
 * after all older qualifying days (`streakPrefix`, the fold `streakBase` continues from), so
 * the result is exactly the full-history one — including the longest streak ever. That state
 * is cached per process and only rebuilt (one read of the older rows, as before) when the
 * window start, threshold or rest days change, or an aggregate fingerprint of the older rows
 * does (a session edited, deleted or logged in the past). The fingerprint is computed in the
 * database over the index range, so no older row is transferred or bucketed.
 *
 * The duration rule (span minus pauses, `duration_min` fallback, millisecond precision) stays
 * the one TS code (`loggedMinutesByDay`); SQL only narrows which rows are read. Called from
 * the root layout `load`, which re-runs only on `refreshAll`.
 */
import { and, eq, gte, lt, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { sessions } from '#lib/server/db/schema.ts';
import { addDays, todayISO } from '#lib/dates.ts';
import { dayBounds } from '#lib/manual-log.ts';
import { loggedMinutesByDay } from '#lib/stats-core.ts';
import {
	streakBase,
	streakPrefix,
	streakThreshold,
	type StreakBase,
	type StreakPrefix
} from '#lib/streak.ts';

/** Days before today whose sessions are read on every call. */
export const STREAK_WINDOW_DAYS = 62;

const columns = {
	startedAt: sessions.startedAt,
	endedAt: sessions.endedAt,
	pausedMs: sessions.pausedMs,
	durationMin: sessions.durationMin
};

/**
 * Cheap change detector over the completed sessions started before `before`: row count and
 * sums of every column the duration rule reads. Any edit, delete or insert there moves it.
 */
async function olderFingerprint(before: Date): Promise<string> {
	const ms = (col: unknown) => sql`coalesce(sum(extract(epoch from ${col}) * 1000), 0)`;
	const [row] = await db
		.select({
			fp: sql<string>`concat_ws('|', count(*), coalesce(sum(${sessions.durationMin}), 0),
				coalesce(sum(${sessions.pausedMs}), 0), ${ms(sessions.startedAt)}, ${ms(sessions.endedAt)})`
		})
		.from(sessions)
		.where(and(eq(sessions.state, 'completed'), lt(sessions.startedAt, before)));
	return row?.fp ?? '';
}

interface CachedPrefix {
	key: string;
	fingerprint: string;
	prefix: StreakPrefix;
}
let cached: CachedPrefix | null = null;

async function olderPrefix(
	from: string,
	fromStart: Date,
	threshold: number,
	restMask: number
): Promise<StreakPrefix> {
	const key = `${from}|${threshold}|${restMask}`;
	const fingerprint = await olderFingerprint(fromStart);
	if (cached && cached.key === key && cached.fingerprint === fingerprint) return cached.prefix;
	const rows = await db
		.select(columns)
		.from(sessions)
		.where(and(eq(sessions.state, 'completed'), lt(sessions.startedAt, fromStart)));
	const prefix = streakPrefix({
		minutesByDay: loggedMinutesByDay(rows),
		before: from,
		threshold,
		restMask
	});
	cached = { key, fingerprint, prefix };
	return prefix;
}

/** The streak through yesterday for the current goal (`null` = fallback) and rest days. */
export async function loadStreakBase(
	dailyGoalMin: number | null,
	restMask: number
): Promise<StreakBase> {
	const today = todayISO();
	const { start } = dayBounds(today);
	const from = addDays(today, -STREAK_WINDOW_DAYS);
	const { start: fromStart } = dayBounds(from);
	const threshold = streakThreshold(dailyGoalMin);
	const [rows, prefix] = await Promise.all([
		db
			.select(columns)
			.from(sessions)
			.where(
				and(
					eq(sessions.state, 'completed'),
					gte(sessions.startedAt, fromStart),
					lt(sessions.startedAt, start)
				)
			),
		olderPrefix(from, fromStart, threshold.min, restMask)
	]);
	return streakBase({
		minutesByDay: loggedMinutesByDay(rows),
		today,
		threshold: threshold.min,
		fromGoal: threshold.fromGoal,
		restMask,
		prefix
	});
}
