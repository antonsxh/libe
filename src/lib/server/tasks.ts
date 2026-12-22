/**
 * Task data access — generic so later milestones (day lists, "other" list, plan board)
 * can reuse it. A task's *list* is
 *   - scheduled (day set): all tasks of the same kind on that day — quest work of every quest
 *     shares one list, exactly as Home/Plan show it;
 *   - backlog (day null): the tasks of one quest (or all "other" tasks) without a day.
 * Top/bottom inserts and move up/down operate within that list only.
 */
import {
	and,
	asc,
	count,
	desc,
	eq,
	gte,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
	or,
	sql,
	type SQL
} from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { quests, sessions, taskSeries, tasks, type Task } from '#lib/server/db/schema.ts';
import { sessionMinutes } from '#lib/stats-core.ts';
import { dropIntoList, moveWithinGroup, orderAtBottom, orderAtTop } from '#lib/ordering.ts';
import { addDays } from '#lib/dates.ts';
import { appendOrders, compareOverdue } from '#lib/overdue.ts';
import { lockLists, lockTimer } from '#lib/server/locks.ts';
import { broadcastTimer, completeTaskDone } from '#lib/server/timer.ts';

export type MoveDirection = 'up' | 'down';
export type ListPosition = 'top' | 'bottom';
export type TaskKind = 'quest' | 'other';

export interface TaskInput {
	/** Chosen by the client (an optimistic add); default: a new one. */
	id?: string;
	title: string;
	description?: string;
	/** Planned minutes; null/undefined = unset. */
	durationMin?: number | null;
	/** ISO day; null/undefined = backlog. */
	day?: string | null;
	/** Occurrence of a repeating task (`server/recurrence.ts`): its series and series day. */
	seriesId?: string | null;
	occurrenceDay?: string | null;
}

export type TaskTarget = { kind: 'quest'; questId: string } | { kind: 'other' };

export async function getTask(id: string): Promise<Task | undefined> {
	const [task] = await db.select().from(tasks).where(eq(tasks.id, id));
	return task;
}

/**
 * A task joined with its quest's name/colour (both null for tasks of kind `other`) and, for an
 * occurrence of a series that still repeats, the series' rule and start day (`#lib/recurrence.ts`;
 * null for one-off tasks and once the series was stopped).
 */
export interface TaskWithQuest extends Task {
	questName: string | null;
	questColor: string | null;
	repeat: { rule: string; startDay: string } | null;
	/**
	 * Any session row (logged time, or a running timer): deleting it needs `confirm=1`
	 * (`deleteTaskGuarded`), so the client removes only rows without one at once.
	 */
	hasTime: boolean;
}

const taskWithQuestSelect = {
	task: tasks,
	questName: quests.name,
	questColor: quests.color,
	repeatRule: sql<
		string | null
	>`case when ${taskSeries.endDay} is null then ${taskSeries.recurrenceRule} end`,
	repeatStart: taskSeries.startDay,
	hasTime: sql<boolean>`exists (select 1 from ${sessions} where ${sessions.taskId} = ${tasks.id})`
};

function flattenTask(row: {
	task: Task;
	questName: string | null;
	questColor: string | null;
	repeatRule: string | null;
	repeatStart: string | null;
	hasTime: boolean;
}): TaskWithQuest {
	return {
		...row.task,
		questName: row.questName,
		questColor: row.questColor,
		hasTime: row.hasTime,
		repeat:
			row.repeatRule && row.repeatStart ? { rule: row.repeatRule, startDay: row.repeatStart } : null
	};
}

/** One task with its quest's name/colour. */
export async function getTaskWithQuest(id: string): Promise<TaskWithQuest | undefined> {
	const [row] = await db
		.select(taskWithQuestSelect)
		.from(tasks)
		.leftJoin(quests, eq(quests.id, tasks.questId))
		.leftJoin(taskSeries, eq(taskSeries.id, tasks.seriesId))
		.where(eq(tasks.id, id));
	return row ? flattenTask(row) : undefined;
}

/** Open ("today") tasks of one kind for a day, in list order, with the quest joined. */
export async function listDayTasks(day: string, kind: TaskKind): Promise<TaskWithQuest[]> {
	const rows = await db
		.select(taskWithQuestSelect)
		.from(tasks)
		.leftJoin(quests, eq(quests.id, tasks.questId))
		.leftJoin(taskSeries, eq(taskSeries.id, tasks.seriesId))
		.where(and(eq(tasks.day, day), eq(tasks.kind, kind)))
		.orderBy(asc(tasks.order), asc(tasks.createdAt));
	return rows.map(flattenTask);
}

/** Backlog tasks (day = null) of all open quests, grouped by quest order then list order. */
export async function listOpenBacklog(): Promise<TaskWithQuest[]> {
	const rows = await db
		.select(taskWithQuestSelect)
		.from(tasks)
		.innerJoin(quests, eq(quests.id, tasks.questId))
		.leftJoin(taskSeries, eq(taskSeries.id, tasks.seriesId))
		.where(and(isNull(tasks.day), isNull(quests.closedAt)))
		.orderBy(asc(quests.order), asc(quests.createdAt), asc(tasks.order), asc(tasks.createdAt));
	return rows.map(flattenTask);
}

/** Backlog tasks of kind `other` (no quest, no day), in list order. */
export async function listOtherBacklog(): Promise<TaskWithQuest[]> {
	const rows = await db
		.select(taskWithQuestSelect)
		.from(tasks)
		.leftJoin(quests, eq(quests.id, tasks.questId))
		.leftJoin(taskSeries, eq(taskSeries.id, tasks.seriesId))
		.where(and(isNull(tasks.day), eq(tasks.kind, 'other')))
		.orderBy(asc(tasks.order), asc(tasks.createdAt));
	return rows.map(flattenTask);
}

/** Every task scheduled Mon–Sun of the week starting `monday`, quest joined, by day then list order. */
export async function listWeekTasks(monday: string): Promise<TaskWithQuest[]> {
	const rows = await db
		.select(taskWithQuestSelect)
		.from(tasks)
		.leftJoin(quests, eq(quests.id, tasks.questId))
		.leftJoin(taskSeries, eq(taskSeries.id, tasks.seriesId))
		.where(and(gte(tasks.day, monday), lte(tasks.day, addDays(monday, 6))))
		.orderBy(asc(tasks.day), asc(tasks.order), asc(tasks.createdAt));
	return rows.map(flattenTask);
}

/**
 * SQL twin of `isOverdue` (`#lib/overdue.ts`): planned before `today`, not done, of kind
 * `other` or of an open quest, and — for an occurrence of a repeating task — not superseded by
 * a later occurrence of the same series due by today. Needs `quests` left-joined on the task's
 * quest.
 */
function overdueCondition(today: string) {
	return and(
		lt(tasks.day, today),
		isNull(tasks.doneAt),
		or(eq(tasks.kind, 'other'), isNull(quests.closedAt)),
		notSuperseded(today)
	);
}

/** No later occurrence of the task's series lies on or before `today` (true for one-offs). */
function notSuperseded(today: string) {
	return sql`not exists (select 1 from ${tasks} as later where later.series_id = ${tasks.seriesId} and later.occurrence_day > ${tasks.occurrenceDay} and later.occurrence_day <= ${today})`;
}

/**
 * Overdue tasks (see `#lib/overdue.ts`) with the quest joined, in display order: most recent
 * day first, then list order (`compareOverdue`). `limit`: only the first ones — plus every one
 * planned within `within` (the week Plan shows marks its overdue cards).
 */
export async function listOverdue(
	today: string,
	opts: { limit?: number | null; within?: { from: string; to: string } } = {}
): Promise<TaskWithQuest[]> {
	const query = (extra?: SQL) =>
		db
			.select(taskWithQuestSelect)
			.from(tasks)
			.leftJoin(quests, eq(quests.id, tasks.questId))
			.leftJoin(taskSeries, eq(taskSeries.id, tasks.seriesId))
			.where(extra ? and(overdueCondition(today), extra) : overdueCondition(today))
			.orderBy(desc(tasks.day), asc(tasks.order), asc(tasks.createdAt));
	const limit = opts.limit ?? null;
	if (limit === null) return (await query()).map(flattenTask);
	const within = opts.within;
	const [first, inWeek] = await Promise.all([
		query().limit(limit),
		within ? query(and(gte(tasks.day, within.from), lte(tasks.day, within.to))) : []
	]);
	const byId = new Map(first.map((row) => [row.task.id, row]));
	for (const row of inWeek) byId.set(row.task.id, row);
	return [...byId.values()].map(flattenTask).sort(compareOverdue);
}

/**
 * Root layout counts in one query on `tasks_open_day_idx`: `overdue` (the nav dot) and
 * `badge` = today's open tasks + overdue ones (the app icon badge, also sent in push
 * payloads). Both leave out closed quests' tasks, like the lists.
 */
export async function taskCounts(today: string): Promise<{ overdue: number; badge: number }> {
	const [row] = await db
		.select({
			badge: count(),
			overdue: sql<number>`count(*) filter (where ${tasks.day} < ${today})`.mapWith(Number)
		})
		.from(tasks)
		.leftJoin(quests, eq(quests.id, tasks.questId))
		.where(
			and(
				lte(tasks.day, today),
				isNull(tasks.doneAt),
				or(eq(tasks.kind, 'other'), isNull(quests.closedAt)),
				or(eq(tasks.day, today), notSuperseded(today))
			)
		);
	return { overdue: row?.overdue ?? 0, badge: row?.badge ?? 0 };
}

/**
 * Explicit reschedule of overdue tasks (Home's "Today" / "All to today", Plan's Overdue group,
 * the palette): `ids` (only those still overdue move — a stale form can't move anything
 * else) or `'all'`, onto `day`, appended to the end of the target day's lists in their
 * overdue display order. One transaction. Returns how many tasks moved.
 */
export async function rescheduleOverdue(
	ids: readonly string[] | 'all',
	day: string,
	today: string
): Promise<number> {
	return db.transaction(async (tx) => {
		await lockLists(tx);
		const rows = await tx
			.select({ id: tasks.id, kind: tasks.kind })
			.from(tasks)
			.leftJoin(quests, eq(quests.id, tasks.questId))
			.where(
				ids === 'all'
					? overdueCondition(today)
					: and(overdueCondition(today), inArray(tasks.id, [...ids]))
			)
			.orderBy(desc(tasks.day), asc(tasks.order), asc(tasks.createdAt))
			.for('update', { of: tasks });
		if (rows.length === 0) return 0;
		const bounds = await tx
			.select({ kind: tasks.kind, max: sql<number | null>`max(${tasks.order})` })
			.from(tasks)
			.where(eq(tasks.day, day))
			.groupBy(tasks.kind);
		const orders = appendOrders(
			rows,
			Object.fromEntries(bounds.map((b) => [b.kind, b.max === null ? null : Number(b.max)]))
		);
		// One set-based UPDATE (like `renumber`) instead of one per task; no unique
		// constraint involves `day` or `sort_order`, so the whole batch can move at once.
		const values = sql.join(
			[...orders].map(([id, order]) => sql`(${id}::uuid, ${day}::date, ${order}::int)`),
			sql`, `
		);
		await tx.execute(
			sql`update ${tasks} set day = v.d, sort_order = v.ord
				from (values ${values}) as v(id, d, ord)
				where ${tasks.id} = v.id`
		);
		return rows.length;
	});
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The task, unchanged by others until the transaction ends; undefined when it is gone. */
async function lockTask(tx: Tx, id: string): Promise<Task | undefined> {
	const [task] = await tx.select().from(tasks).where(eq(tasks.id, id)).for('update');
	return task;
}

/** A task's sibling scope — see the module comment. */
function inListCondition(task: Pick<Task, 'kind' | 'questId' | 'day'>) {
	if (task.day) return and(eq(tasks.day, task.day), eq(tasks.kind, task.kind));
	return and(
		isNull(tasks.day),
		task.questId ? eq(tasks.questId, task.questId) : isNull(tasks.questId)
	);
}

/** Tasks of one quest without a day (the backlog), in list order. */
export async function listQuestBacklog(questId: string): Promise<Task[]> {
	return db
		.select()
		.from(tasks)
		.where(and(eq(tasks.questId, questId), isNull(tasks.day)))
		.orderBy(asc(tasks.order), asc(tasks.createdAt));
}

/**
 * Tasks of one quest that have a day, ordered by day then list order — those on or after
 * `since` only (null = all), and how many lie before it (the quest detail's "Show N earlier").
 */
export async function listQuestScheduled(
	questId: string,
	since: string | null = null
): Promise<{ tasks: (Task & { day: string })[]; earlier: number }> {
	const [rows, [before]] = await Promise.all([
		db
			.select()
			.from(tasks)
			.where(
				and(
					eq(tasks.questId, questId),
					since === null ? isNotNull(tasks.day) : gte(tasks.day, since)
				)
			)
			.orderBy(asc(tasks.day), asc(tasks.order), asc(tasks.createdAt)),
		since === null
			? Promise.resolve([{ n: 0 }])
			: db
					.select({ n: count() })
					.from(tasks)
					.where(and(eq(tasks.questId, questId), lt(tasks.day, since)))
	]);
	return {
		tasks: rows.filter((t): t is Task & { day: string } => t.day !== null),
		earlier: before?.n ?? 0
	};
}

/** Insert at the top (`order = min − 1`) or bottom (`order = max + 1`) of the target list. */
export async function createTask(
	target: TaskTarget,
	input: TaskInput,
	position: ListPosition = 'bottom',
	tx: Pick<typeof db, 'select' | 'insert'> = db
): Promise<Task> {
	const day = input.day ?? null;
	const questId = target.kind === 'quest' ? target.questId : null;
	const [bound] = await tx
		.select({
			bound:
				position === 'top'
					? sql<number | null>`min(${tasks.order})`
					: sql<number | null>`max(${tasks.order})`
		})
		.from(tasks)
		.where(inListCondition({ kind: target.kind, questId, day }));
	const order = position === 'top' ? orderAtTop(bound?.bound) : orderAtBottom(bound?.bound);
	const [task] = await tx
		.insert(tasks)
		.values({
			id: input.id,
			kind: target.kind,
			questId,
			title: input.title,
			description: input.description ?? '',
			durationMin: input.durationMin ?? null,
			day,
			seriesId: input.seriesId ?? null,
			occurrenceDay: input.occurrenceDay ?? null,
			order
		})
		.returning();
	return task;
}

/**
 * Move a task to another day (or to the backlog with `day = null`), appending at the
 * bottom of the target list. No-op when the task is already there.
 */
export async function moveTaskToDay(id: string, day: string | null): Promise<void> {
	await db.transaction(async (tx) => {
		await lockLists(tx);
		const task = await lockTask(tx, id);
		if (!task || task.day === day) return;
		const [max] = await tx
			.select({ max: sql<number | null>`max(${tasks.order})` })
			.from(tasks)
			.where(inListCondition({ kind: task.kind, questId: task.questId, day }));
		await tx
			.update(tasks)
			.set({ day, order: orderAtBottom(max?.max) })
			.where(eq(tasks.id, id));
	});
}

/**
 * Drag & drop move: put the task into the list for `day` (null = backlog) directly before
 * `beforeId` (null or unknown id = append at the end) and renumber that list 0..n−1. The
 * target list follows the task's own kind/quest (a task's kind never changes by moving);
 * the source list is left gap-tolerant (only the moved row leaves it). See `dropIntoList`.
 */
export async function moveTaskTo(
	id: string,
	day: string | null,
	beforeId: string | null
): Promise<void> {
	await db.transaction(async (tx) => {
		await lockLists(tx);
		const task = await lockTask(tx, id);
		if (!task) return;
		const siblings = await tx
			.select()
			.from(tasks)
			.where(inListCondition({ ...task, day }))
			.orderBy(asc(tasks.order), asc(tasks.createdAt));
		await tx.update(tasks).set({ day }).where(eq(tasks.id, id));
		await renumber(tx, dropIntoList(siblings, task, beforeId));
	});
}

/** Change a task's title and planned minutes (already validated); tells timer clients. */
export async function updateTaskDetails(
	id: string,
	input: { title: string; durationMin: number | null }
): Promise<void> {
	await db
		.update(tasks)
		.set({ title: input.title, durationMin: input.durationMin })
		.where(eq(tasks.id, id));
	// The active timer may show this task's title.
	await broadcastTimer();
}

/**
 * The edit dialog's save (`PATCH /api/tasks/[id]`, already validated): title, notes, planned
 * minutes and quest (`questId` null = Other; kind follows, `tasks_kind_quest_chk`). A task
 * that changes its list (another quest in the backlog, quest ↔ Other on a day) lands at the
 * bottom of the new list on the same day; one that stays keeps its place. The caller has
 * checked that the quest exists and is open. False when the task is gone. Tells timer
 * clients (the active timer may show the title).
 */
export async function updateTask(
	id: string,
	input: { title: string; description: string; durationMin: number | null; questId: string | null }
): Promise<boolean> {
	const kind: TaskKind = input.questId ? 'quest' : 'other';
	const found = await db.transaction(async (tx) => {
		const task = await lockTask(tx, id);
		if (!task) return false;
		// A scheduled task's list is its day's list of its kind; a backlog task's is its quest's.
		const sameList = task.day !== null ? task.kind === kind : task.questId === input.questId;
		const patch: Partial<typeof tasks.$inferInsert> = {
			title: input.title,
			description: input.description,
			durationMin: input.durationMin,
			kind,
			questId: input.questId
		};
		if (!sameList) {
			const [max] = await tx
				.select({ max: sql<number | null>`max(${tasks.order})` })
				.from(tasks)
				.where(inListCondition({ kind, questId: input.questId, day: task.day }));
			patch.order = orderAtBottom(max?.max);
		}
		await tx.update(tasks).set(patch).where(eq(tasks.id, id));
		return true;
	});
	if (found) await broadcastTimer();
	return found;
}

/**
 * Check / uncheck a task. Checking also stops a timer running on the task — its time is kept
 * (`completeTaskDone`) — and answers the minutes that stopped session logged (`null`: no timer
 * of this task was active). Unchecking never starts a timer and keeps a running one.
 */
export async function setTaskDone(id: string, done: boolean): Promise<number | null> {
	if (!done) {
		await db.update(tasks).set({ doneAt: null }).where(eq(tasks.id, id));
		return null;
	}
	return completeTaskDone(id);
}

/**
 * Write `list`'s array indexes as the new `sort_order` values (0..n−1) in **one** statement,
 * touching only the rows whose value changes (was one UPDATE per row). The caller read the list
 * under `lockLists`.
 */
async function renumber(tx: Tx, list: readonly { id: string }[]): Promise<void> {
	if (list.length === 0) return;
	const values = sql.join(
		list.map((t, k) => sql`(${t.id}::uuid, ${k}::int)`),
		sql`, `
	);
	await tx.execute(sql`update ${tasks} set sort_order = v.ord
		from (values ${values}) as v(id, ord)
		where ${tasks.id} = v.id and ${tasks.order} <> v.ord`);
}

/**
 * Logged time that deleting the task would destroy: `null` without any session row, else the
 * minutes of its completed sessions (at least 1 — a running session alone still counts as
 * time). Deleting a task with logged time needs an explicit `confirm=1` (`deleteTaskGuarded`).
 */
async function taskLoggedMin(tx: Tx, id: string): Promise<number | null> {
	const rows = await tx
		.select({
			state: sessions.state,
			startedAt: sessions.startedAt,
			endedAt: sessions.endedAt,
			pausedMs: sessions.pausedMs,
			durationMin: sessions.durationMin
		})
		.from(sessions)
		.where(eq(sessions.taskId, id));
	if (rows.length === 0) return null;
	const min = rows
		.filter((r) => r.state === 'completed')
		.reduce((sum, r) => sum + sessionMinutes(r), 0);
	return Math.max(1, Math.round(min));
}

/** Result of {@link deleteTaskGuarded}: deleted, or refused because logged time would go too. */
export type GuardedDelete = { deleted: true } | { deleted: false; loggedMin: number };

/**
 * Delete a task (cascades to blocks/sessions/pomodoro runs) and tell timer clients; one with
 * logged time only when `confirmed`. Nobody can start a timer or log time on it in between. An
 * occurrence of a repeating task is remembered as skipped, so it is never created again.
 */
export async function deleteTaskGuarded(id: string, confirmed: boolean): Promise<GuardedDelete> {
	const result = await db.transaction(async (tx): Promise<GuardedDelete> => {
		await lockTimer(tx);
		const task = await lockTask(tx, id);
		if (!task) return { deleted: true };
		const loggedMin = confirmed ? null : await taskLoggedMin(tx, id);
		if (loggedMin !== null) return { deleted: false, loggedMin };
		await tx.delete(tasks).where(eq(tasks.id, id));
		if (task.seriesId && task.occurrenceDay)
			await tx
				.update(taskSeries)
				.set({
					skippedDays: sql`array_append(${taskSeries.skippedDays}, ${task.occurrenceDay}::date)`
				})
				.where(
					and(
						eq(taskSeries.id, task.seriesId),
						sql`not (${task.occurrenceDay}::date = any(${taskSeries.skippedDays}))`
					)
				);
		return { deleted: true };
	});
	// The active timer may have belonged to this task — push the fresh state.
	if (result.deleted) await broadcastTimer();
	return result;
}

/** Swap the task with its neighbour in the same list. No-op at the edges. */
export async function moveTask(id: string, dir: MoveDirection): Promise<void> {
	await db.transaction(async (tx) => {
		await lockLists(tx);
		const task = await lockTask(tx, id);
		if (!task) return;
		const siblings = await tx
			.select()
			.from(tasks)
			.where(inListCondition(task))
			.orderBy(asc(tasks.order), asc(tasks.createdAt));
		// Open and done tasks are rendered as separate groups, so only swap within the same group.
		const next = moveWithinGroup(
			siblings,
			id,
			dir,
			(a, b) => (a.doneAt === null) === (b.doneAt === null)
		);
		// Re-number the whole list 0..n-1: swapping bare order values would no-op or
		// create ties when the bucket's values have gaps or start below zero.
		if (next) await renumber(tx, next);
	});
}
