/**
 * Streak data access: logged minutes per day of every completed session started before today
 * (server `TZ`) → {@link StreakBase}. A session counts for the day it started on, the exact rule of
 * `todayLog()` / `dayWeekMinutes`, so "today counts" on Home and a past streak day agree;
 * today itself comes from `todayLog()` on the client (`pageStreak`), live with the timer.
 *
 * One query, grouped by day in Postgres: the history has thousands of sessions but only one row
 * per day comes back. {@link loggedMsSql} is the SQL twin of `sessionMinutes()` (span minus
 * pauses, `duration_min` fallback); change them together. Called from the root layout `load`,
 * which re-runs on every `refreshAll` — after each task mutation, too.
 *
 * Reading and bucketing the whole history was the layout's hot spot (≈ 20 ms of blocked event
 * loop per refresh with a few hundred sessions), so the result is cached. The cache key is the
 * day, the goal, the rest days and a version counter (`data_versions`, bumped by the row-level
 * `sessions` triggers of migration `sessions_version_trigger`) — a primary-key read replaces an
 * aggregate fingerprint: any insert, edit, delete or cascade of a completed past session changes
 * it, while pausing or resuming a running timer (which the streak never reads) does not.
 */
import { and, eq, lt, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { dataVersions, sessions } from '#lib/server/db/schema.ts';
import { todayISO } from '#lib/dates.ts';
import { dayBounds } from '#lib/manual-log.ts';
import { serverTimeZone } from '#lib/server/calendar.ts';
import { streakBase, streakThreshold, type StreakBase } from '#lib/streak.ts';

/** The streak through yesterday for the current goal (`null` = fallback) and rest days. */
export async function loadStreakBase(
	dailyGoalMin: number | null,
	restMask: number
): Promise<StreakBase> {
	const today = todayISO();
	const [row] = await db
		.select({ version: dataVersions.version })
		.from(dataVersions)
		.where(eq(dataVersions.name, 'sessions'));
	const key = `${today}|${dailyGoalMin}|${restMask}|${row?.version ?? 0}`;
	if (cache?.key === key) return cache.base;
	const { start } = dayBounds(today);
	const base = await computeStreakBase(today, start, dailyGoalMin, restMask);
	cache = { key, base };
	return base;
}

/** The last computed streak base and its key (see the module comment). */
let cache: { key: string; base: StreakBase } | null = null;

/** Logged milliseconds of a completed session — `sessionMinutes()` (`#lib/stats-core.ts`) in SQL. */
const loggedMsSql = sql`case
	when ${sessions.endedAt} - ${sessions.startedAt} > ${sessions.pausedMs} * interval '1 millisecond'
	then date_part('epoch', ${sessions.endedAt} - ${sessions.startedAt}) * 1000 - ${sessions.pausedMs}
	else coalesce(${sessions.durationMin}, 0) * 60000
end`;

async function computeStreakBase(
	today: string,
	start: Date,
	dailyGoalMin: number | null,
	restMask: number
): Promise<StreakBase> {
	// The server's zone by name, as `scripts/migrate.ts` hands it to Postgres. Grouped by
	// position: the zone is a parameter, so a repeated expression would not count as the same.
	const day = sql<string>`(${sessions.startedAt} at time zone ${serverTimeZone()})::date::text`;
	const rows = await db
		.select({ day, ms: sql<number>`sum(${loggedMsSql})`.mapWith(Number) })
		.from(sessions)
		.where(and(eq(sessions.state, 'completed'), lt(sessions.startedAt, start)))
		.groupBy(sql`1`);
	const threshold = streakThreshold(dailyGoalMin);
	return streakBase({
		minutesByDay: new Map(rows.filter((r) => r.ms > 0).map((r) => [r.day, r.ms / 60_000])),
		today,
		threshold: threshold.min,
		fromGoal: threshold.fromGoal,
		restMask
	});
}
