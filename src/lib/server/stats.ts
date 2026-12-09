/**
 * Hours per quest, derived from completed sessions joined to their task's quest.
 * Pure bucketing lives in `#lib/stats-core.ts`; only the query is here.
 */
import { and, eq, gte, inArray, lt } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { sessions, tasks } from '#lib/server/db/schema.ts';
import { startOfQuarter, startOfWeek, todayISO } from '#lib/dates.ts';
import { dayBounds } from '#lib/manual-log.ts';
import type { TodayLog } from '#lib/daily-goal.ts';
import {
	aggregateQuestStats,
	dayWeekMinutes,
	hoursWindowStart,
	loggedMsByTask,
	SPARKLINE_WEEKS,
	type QuestStats,
	type SessionRow
} from '#lib/stats-core.ts';

export type { QuestStats };
export { SPARKLINE_WEEKS };

export interface HoursSummary {
	/** Per-quest stats keyed by quest id (quests without sessions in the window are absent). */
	byQuest: Record<string, QuestStats>;
	/** Hours logged this quarter across all sessions, including "other" tasks. */
	quarterTotalH: number;
}

/**
 * Weeks Mon–Sun and the calendar quarter containing the server's "today" (`TZ`),
 * plus sparkline hours for the last {@link SPARKLINE_WEEKS} weeks. Only sessions since
 * {@link hoursWindowStart} — the earlier of the quarter start and the first sparkline week —
 * can change any of those numbers, so the query is bounded at it (`sessions_started_idx`).
 */
export async function questHours(): Promise<HoursSummary> {
	const today = todayISO();
	const since = dayBounds(hoursWindowStart(today)).start;
	const rows = await db
		.select({
			questId: tasks.questId,
			startedAt: sessions.startedAt,
			endedAt: sessions.endedAt,
			pausedMs: sessions.pausedMs,
			durationMin: sessions.durationMin
		})
		.from(sessions)
		.innerJoin(tasks, eq(tasks.id, sessions.taskId))
		.where(and(eq(sessions.state, 'completed'), gte(sessions.startedAt, since)));

	const { byQuest, quarterTotalH } = aggregateQuestStats(rows satisfies SessionRow[], {
		today,
		weeks: SPARKLINE_WEEKS
	});
	return { byQuest: Object.fromEntries(byQuest), quarterTotalH };
}

/**
 * Hours logged in the current Mon–Sun week (completed sessions of every task kind) — Home's
 * header. A session counts for the day of its `started_at` (`dayWeekMinutes`), so only
 * sessions started since Monday 00:00 (server `TZ`) are read (`sessions_started_idx`); the
 * duration rule and the week test stay in `#lib/stats-core.ts`.
 */
export async function weekHours(): Promise<number> {
	const today = todayISO();
	const { start } = dayBounds(startOfWeek(today));
	const rows = await db
		.select({
			startedAt: sessions.startedAt,
			endedAt: sessions.endedAt,
			pausedMs: sessions.pausedMs,
			durationMin: sessions.durationMin
		})
		.from(sessions)
		.where(and(eq(sessions.state, 'completed'), gte(sessions.startedAt, start)));
	return dayWeekMinutes(rows, { today }).weekMin / 60;
}

/**
 * Logged milliseconds (all completed sessions, any day) of the given tasks, keyed by task id —
 * only the rows Home shows (`sessions_task_idx`); tasks without time are absent.
 */
export async function loggedByTask(taskIds: readonly string[]): Promise<Record<string, number>> {
	if (taskIds.length === 0) return {};
	const rows = await db
		.select({
			taskId: sessions.taskId,
			startedAt: sessions.startedAt,
			endedAt: sessions.endedAt,
			pausedMs: sessions.pausedMs,
			durationMin: sessions.durationMin
		})
		.from(sessions)
		.where(and(eq(sessions.state, 'completed'), inArray(sessions.taskId, [...taskIds])));
	return Object.fromEntries(loggedMsByTask(rows));
}

/**
 * Minutes logged today — Home's "today" stat and the daily-goal ring (root layout data, every
 * page). Completed sessions of every task kind attributed to the day of their `started_at`
 * in the server timezone (`dayWeekMinutes`, the same rule as the week total); only today's
 * rows are read (`sessions_started_idx`). The active session is not included — clients add
 * its running time from the timer snapshot (`liveLoggedMin`).
 */
export async function todayLog(): Promise<TodayLog> {
	const day = todayISO();
	const { start, end } = dayBounds(day);
	const rows = await db
		.select({
			startedAt: sessions.startedAt,
			endedAt: sessions.endedAt,
			pausedMs: sessions.pausedMs,
			durationMin: sessions.durationMin
		})
		.from(sessions)
		.where(
			and(
				eq(sessions.state, 'completed'),
				gte(sessions.startedAt, start),
				lt(sessions.startedAt, end)
			)
		);
	const { todayMin } = dayWeekMinutes(rows, { today: day });
	return { day, loggedMin: todayMin, start: start.getTime(), end: end.getTime() };
}

export interface QuestDetailTime {
	/** This week's / this quarter's hours of the quest (zero without sessions). */
	weekH: number;
	quarterH: number;
	/** Logged milliseconds per task of `taskIds`. */
	byTaskMs: Record<string, number>;
}

/**
 * Logged time of one quest (the quest detail's summary) and of the rows it shows (`taskIds`).
 * Sessions count by their start day, so the summary reads only those since this week's or this
 * quarter's start (`sessions_started_idx`) — not the quest's whole history.
 */
export async function questDetailTime(
	questId: string,
	taskIds: readonly string[]
): Promise<QuestDetailTime> {
	const today = todayISO();
	const monday = startOfWeek(today);
	const quarter = startOfQuarter(today);
	const { start } = dayBounds(monday < quarter ? monday : quarter);
	const [rows, byTaskMs] = await Promise.all([
		db
			.select({
				taskId: sessions.taskId,
				questId: tasks.questId,
				startedAt: sessions.startedAt,
				endedAt: sessions.endedAt,
				pausedMs: sessions.pausedMs,
				durationMin: sessions.durationMin
			})
			.from(sessions)
			.innerJoin(tasks, eq(tasks.id, sessions.taskId))
			.where(
				and(
					eq(sessions.state, 'completed'),
					eq(tasks.questId, questId),
					gte(sessions.startedAt, start)
				)
			),
		loggedByTask(taskIds)
	]);
	const { byQuest } = aggregateQuestStats(rows, { today, weeks: 1 });
	const stats = byQuest.get(questId);
	return { weekH: stats?.weekH ?? 0, quarterH: stats?.quarterH ?? 0, byTaskMs };
}
