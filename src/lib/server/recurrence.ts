/**
 * Repeating tasks — data access. A series (`task_series`) is the template; each occurrence is
 * an ordinary `tasks` row with `series_id` + `occurrence_day` (unique together), so done state,
 * sessions, blocks, moves, overdue and stats need no special case. Rules: `#lib/recurrence.ts`.
 *
 * Occurrences are created lazily, when a page shows their day (`ensureOccurrences`): never for
 * a day before today (a missed day is not back-filled), never twice (the unique index), and
 * never again once deleted by hand (`skipped_days`, see `deleteTaskGuarded`). A closed quest's series
 * makes nothing until the quest is reopened. "Stop repeating" ends the series at an occurrence
 * and removes the later, untouched ones.
 */
import { and, eq, gt, gte, inArray, isNull, lte, notExists, or, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	pomodoroRuns,
	quests,
	sessions,
	taskSeries,
	tasks,
	type Task
} from '#lib/server/db/schema.ts';
import { createTask, type ListPosition, type TaskTarget } from '#lib/server/tasks.ts';
import { lockLists, lockTimer } from '#lib/server/locks.ts';
import { appendOrders } from '#lib/overdue.ts';
import { occurrencesBetween } from '#lib/recurrence.ts';
import { todayISO } from '#lib/dates.ts';

const ensured = new WeakMap<object, Map<string, Promise<void>>>();

/**
 * {@link ensureOccurrences} at most once per request (`event.locals` is the request's scope):
 * the root layout and a page `load` of one navigation run in parallel and both need today's
 * occurrences. Scoped to the request, so a later request — after a series was created, edited
 * or stopped, or after midnight — always runs it again.
 */
export function ensureOccurrencesOnce(
	scope: object,
	from: string,
	to: string,
	today = todayISO()
): Promise<void> {
	let calls = ensured.get(scope);
	if (!calls) ensured.set(scope, (calls = new Map()));
	const key = `${from}|${to}|${today}`;
	let call = calls.get(key);
	if (!call) calls.set(key, (call = ensureOccurrences(from, to, today)));
	return call;
}

/**
 * Add a repeating task on `day`: the series (rule anchored on `day`) and its first occurrence
 * on that day, placed like any added task (`position`).
 */
export async function createRepeatingTask(
	target: TaskTarget,
	input: { id?: string; title: string; durationMin: number | null },
	day: string,
	rule: string,
	position: ListPosition = 'bottom'
): Promise<Task> {
	// One transaction: a page opened in between would create the first occurrence itself.
	return db.transaction(async (tx) => {
		const [series] = await tx
			.insert(taskSeries)
			.values({
				kind: target.kind,
				questId: target.kind === 'quest' ? target.questId : null,
				title: input.title,
				durationMin: input.durationMin,
				recurrenceRule: rule,
				startDay: day
			})
			.returning();
		const occurrence = { ...input, day, seriesId: series.id, occurrenceDay: day };
		return createTask(target, occurrence, position, tx);
	});
}

type Executor = Pick<typeof db, 'select'>;

/** The occurrences in `start‥to` that running series should have and don't, in series order. */
async function missingOccurrences(q: Executor, start: string, to: string) {
	const series = await q
		.select({
			id: taskSeries.id,
			kind: taskSeries.kind,
			questId: taskSeries.questId,
			title: taskSeries.title,
			durationMin: taskSeries.durationMin,
			recurrenceRule: taskSeries.recurrenceRule,
			startDay: taskSeries.startDay,
			endDay: taskSeries.endDay,
			skippedDays: taskSeries.skippedDays
		})
		.from(taskSeries)
		.leftJoin(quests, eq(quests.id, taskSeries.questId))
		.where(
			and(
				lte(taskSeries.startDay, to),
				or(isNull(taskSeries.endDay), gte(taskSeries.endDay, start)),
				or(eq(taskSeries.kind, 'other'), isNull(quests.closedAt))
			)
		)
		.orderBy(taskSeries.createdAt, taskSeries.id);
	const wanted = series.flatMap((s) =>
		occurrencesBetween(s, start, to).map((day) => ({ series: s, day }))
	);
	if (wanted.length === 0) return [];
	const existing = await q
		.select({ seriesId: tasks.seriesId, day: tasks.occurrenceDay })
		.from(tasks)
		.where(
			and(
				inArray(
					tasks.seriesId,
					series.map((s) => s.id)
				),
				gte(tasks.occurrenceDay, start),
				lte(tasks.occurrenceDay, to)
			)
		);
	const have = new Set(existing.map((e) => `${e.seriesId}|${e.day}`));
	return wanted.filter((w) => !have.has(`${w.series.id}|${w.day}`));
}

/**
 * Create the missing occurrences of every running series in `from‥to` (clipped to start at
 * today), appended to the end of their day's list (quest work / Other) in series order.
 * Cheap when nothing is missing. Otherwise it locks the series and looks again: an occurrence
 * deleted or a series stopped since the first look must not come back.
 */
export async function ensureOccurrences(
	from: string,
	to: string,
	today = todayISO()
): Promise<void> {
	const start = from < today ? today : from;
	if (to < start) return;
	const seen = await missingOccurrences(db, start, to);
	if (seen.length === 0) return;
	const ids = [...new Set(seen.map((m) => m.series.id))];
	await db.transaction(async (tx) => {
		const locked = await tx
			.select({ id: taskSeries.id })
			.from(taskSeries)
			.where(inArray(taskSeries.id, ids))
			.orderBy(taskSeries.id)
			.for('update');
		const mine = new Set(locked.map((s) => s.id));
		const missing = (await missingOccurrences(tx, start, to)).filter((m) => mine.has(m.series.id));
		if (missing.length === 0) return;

		const days = [...new Set(missing.map((m) => m.day))];
		const bounds = await tx
			.select({ day: tasks.day, kind: tasks.kind, max: sql<number | null>`max(${tasks.order})` })
			.from(tasks)
			.where(inArray(tasks.day, days))
			.groupBy(tasks.day, tasks.kind);
		const rows = days.flatMap((day) => {
			const onDay = missing.filter((m) => m.day === day);
			const maxOf = (kind: 'quest' | 'other') => {
				const b = bounds.find((x) => x.day === day && x.kind === kind);
				return b?.max === null || b?.max === undefined ? null : Number(b.max);
			};
			const orders = appendOrders(
				onDay.map((m) => ({ id: m.series.id, kind: m.series.kind })),
				{ quest: maxOf('quest'), other: maxOf('other') }
			);
			return onDay.map((m) => ({
				kind: m.series.kind,
				questId: m.series.questId,
				title: m.series.title,
				durationMin: m.series.durationMin,
				day,
				seriesId: m.series.id,
				occurrenceDay: day,
				order: orders.get(m.series.id) ?? 0
			}));
		});
		await tx.insert(tasks).values(rows).onConflictDoNothing();
	});
}

/**
 * "Stop repeating" on an occurrence: the series ends on that occurrence's day (it and earlier
 * ones stay), and later occurrences nobody touched yet — not done, no logged time, no
 * pomodoro run — are removed. Returns false when the task is not an occurrence of a running
 * series.
 */
export async function stopRepeating(taskId: string): Promise<boolean> {
	return db.transaction(async (tx) => {
		// A timer started on a later occurrence meanwhile makes it one that stays.
		await lockTimer(tx);
		await lockLists(tx);
		const [task] = await tx
			.select({ seriesId: tasks.seriesId, occurrenceDay: tasks.occurrenceDay })
			.from(tasks)
			.where(eq(tasks.id, taskId));
		if (!task?.seriesId || !task.occurrenceDay) return false;
		const ended = await tx
			.update(taskSeries)
			.set({ endDay: task.occurrenceDay })
			.where(and(eq(taskSeries.id, task.seriesId), isNull(taskSeries.endDay)))
			.returning({ id: taskSeries.id });
		if (ended.length === 0) return false;
		await tx
			.delete(tasks)
			.where(
				and(
					eq(tasks.seriesId, task.seriesId),
					gt(tasks.occurrenceDay, task.occurrenceDay),
					isNull(tasks.doneAt),
					notExists(tx.select().from(sessions).where(eq(sessions.taskId, tasks.id))),
					notExists(tx.select().from(pomodoroRuns).where(eq(pomodoroRuns.taskId, tasks.id)))
				)
			);
		return true;
	});
}
