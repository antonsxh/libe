/**
 * Streak data access: logged minutes per day of every completed session started before today
 * (server `TZ`) → {@link StreakBase}. Bucketing (`loggedMinutesByDay`) has the exact rule of
 * `todayLog()` / `dayWeekMinutes`, so "today counts" on Home and a past streak day agree;
 * today itself comes from `todayLog()` on the client (`pageStreak`), live with the timer.
 *
 * One query over the minimal columns (single user: thousands of rows at most), bucketed in TS
 * rather than grouped in SQL, so the duration rule (span minus pauses, `duration_min` fallback,
 * millisecond precision) is the same code as everywhere else. Called from the root layout
 * `load`, which re-runs on every `refreshAll` — after each task mutation, too.
 *
 * Reading and bucketing the whole history was the layout's hot spot (≈ 20 ms of blocked event
 * loop per refresh with a few hundred sessions), so the result is cached: a cheap aggregate
 * over the same rows (count and sums of every column the rule reads — computed in Postgres,
 * nothing is shipped) is the cache key together with the day, goal and rest days. Any
 * insert, edit, delete or cascade of a completed past session changes it.
 */
import { and, eq, lt, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { sessions } from '#lib/server/db/schema.ts';
import { todayISO } from '#lib/dates.ts';
import { dayBounds } from '#lib/manual-log.ts';
import { loggedMinutesByDay } from '#lib/stats-core.ts';
import { streakBase, streakThreshold, type StreakBase } from '#lib/streak.ts';

/** The streak through yesterday for the current goal (`null` = fallback) and rest days. */
export async function loadStreakBase(
	dailyGoalMin: number | null,
	restMask: number
): Promise<StreakBase> {
	const today = todayISO();
	const { start } = dayBounds(today);
	const past = and(eq(sessions.state, 'completed'), lt(sessions.startedAt, start));
	const [print] = await db
		.select({
			print: sql<string>`concat_ws(':', count(*),
				sum(extract(epoch from ${sessions.startedAt})),
				sum(extract(epoch from ${sessions.endedAt})),
				sum(${sessions.pausedMs}), sum(${sessions.durationMin}))`
		})
		.from(sessions)
		.where(past);
	const key = `${today}|${dailyGoalMin}|${restMask}|${print?.print ?? ''}`;
	if (cache?.key === key) return cache.base;
	const base = await computeStreakBase(today, start, dailyGoalMin, restMask);
	cache = { key, base };
	return base;
}

/** The last computed streak base and its key (see the module comment). */
let cache: { key: string; base: StreakBase } | null = null;

async function computeStreakBase(
	today: string,
	start: Date,
	dailyGoalMin: number | null,
	restMask: number
): Promise<StreakBase> {
	const rows = await db
		.select({
			startedAt: sessions.startedAt,
			endedAt: sessions.endedAt,
			pausedMs: sessions.pausedMs,
			durationMin: sessions.durationMin
		})
		.from(sessions)
		.where(and(eq(sessions.state, 'completed'), lt(sessions.startedAt, start)));
	const threshold = streakThreshold(dailyGoalMin);
	return streakBase({
		minutesByDay: loggedMinutesByDay(rows),
		today,
		threshold: threshold.min,
		fromGoal: threshold.fromGoal,
		restMask
	});
}
