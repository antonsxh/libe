/** Logged sessions of a task: manual entries ("Log time afterwards") and the per-day list. */
import { and, asc, eq, gte, lt, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { sessions, tasks } from '#lib/server/db/schema.ts';
import { dayBounds } from '#lib/manual-log.ts';
import { sessionMinutes } from '#lib/stats-core.ts';

export interface LoggedSession {
	id: string;
	source: 'focus' | 'manual' | 'pomodoro';
	startedAt: number;
	endedAt: number | null;
	/** Logged minutes (wall time minus pauses). */
	minutes: number;
}

/** Completed sessions of a task that started on `day` (server TZ), oldest first. */
export async function listTaskSessionsOnDay(taskId: string, day: string): Promise<LoggedSession[]> {
	const { start, end } = dayBounds(day);
	const rows = await db
		.select()
		.from(sessions)
		.where(
			and(
				eq(sessions.taskId, taskId),
				eq(sessions.state, 'completed'),
				gte(sessions.startedAt, start),
				lt(sessions.startedAt, end)
			)
		)
		.orderBy(asc(sessions.startedAt));
	return rows.map((s) => ({
		id: s.id,
		source: s.source,
		startedAt: s.startedAt.getTime(),
		endedAt: s.endedAt?.getTime() ?? null,
		minutes: Math.round(sessionMinutes(s))
	}));
}

type Executor = Pick<typeof db, 'insert' | 'select'>;

export interface ManualSessionInput {
	taskId: string;
	startedAt: Date;
	endedAt: Date;
	durationMin: number;
}

async function insertManualSession(input: ManualSessionInput, tx: Executor): Promise<string> {
	const [row] = await tx
		.insert(sessions)
		.values({
			taskId: input.taskId,
			state: 'completed',
			startedAt: input.startedAt,
			endedAt: input.endedAt,
			durationMin: input.durationMin,
			source: 'manual'
		})
		.returning({ id: sessions.id });
	return row.id;
}

/** Lock the task a session is about to be written for; false when it is gone. */
async function lockTaskRow(tx: Executor, id: string): Promise<boolean> {
	const rows = await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, id)).for('update');
	return rows.length > 0;
}

/** Log time by hand; null when the task was deleted meanwhile. */
export async function createManualSession(input: ManualSessionInput): Promise<string | null> {
	return db.transaction(async (tx) =>
		(await lockTaskRow(tx, input.taskId)) ? insertManualSession(input, tx) : null
	);
}

/** A completed session of the task shares at least a minute with `[start, end)`. */
export async function hasLoggedTime(
	taskId: string,
	start: Date,
	end: Date,
	tx: Executor = db
): Promise<boolean> {
	const spanEnd = sql`coalesce(${sessions.endedAt}, ${sessions.startedAt} + make_interval(mins => coalesce(${sessions.durationMin}, 0)))`;
	const shared = sql`extract(epoch from least(${spanEnd}, ${end.toISOString()}::timestamptz) - greatest(${sessions.startedAt}, ${start.toISOString()}::timestamptz))`;
	const rows = await tx
		.select({ id: sessions.id })
		.from(sessions)
		.where(and(eq(sessions.taskId, taskId), eq(sessions.state, 'completed'), sql`${shared} >= 60`))
		.limit(1);
	return rows.length > 0;
}

/**
 * Create a manual session unless the task already has time logged within `planned` ("Log as
 * planned" must not count a block twice). The task row is locked, so two taps at once log it
 * once.
 */
export async function createSessionIfUnlogged(
	input: ManualSessionInput,
	planned: { start: Date; end: Date }
): Promise<{ ok: true; id: string } | { ok: false; because: 'logged' | 'gone' }> {
	return db.transaction(async (tx) => {
		if (!(await lockTaskRow(tx, input.taskId))) return { ok: false, because: 'gone' };
		if (await hasLoggedTime(input.taskId, planned.start, planned.end, tx))
			return { ok: false, because: 'logged' };
		return { ok: true, id: await insertManualSession(input, tx) };
	});
}

/** A completed session by id (active ones are owned by the timer). */
export async function getLoggedSession(id: string) {
	const [row] = await db
		.select()
		.from(sessions)
		.where(and(eq(sessions.id, id), eq(sessions.state, 'completed')));
	return row;
}

/**
 * Manual adjustment of a completed session (calendar edit): new task and span. Pauses are
 * kept only when the span is unchanged — an edited span is taken as the time worked.
 * `duration_min` of manual logs follows the span (it is their logged length).
 */
export async function updateLoggedSession(
	id: string,
	input: { taskId: string; startedAt: Date; endedAt: Date; durationMin: number }
): Promise<boolean> {
	const current = await getLoggedSession(id);
	if (!current) return false;
	const sameSpan =
		current.startedAt.getTime() === input.startedAt.getTime() &&
		current.endedAt?.getTime() === input.endedAt.getTime();
	const rows = await db
		.update(sessions)
		.set({
			taskId: input.taskId,
			startedAt: input.startedAt,
			endedAt: input.endedAt,
			pausedMs: sameSpan ? current.pausedMs : 0,
			durationMin: current.source === 'manual' ? input.durationMin : current.durationMin
		})
		.where(and(eq(sessions.id, id), eq(sessions.state, 'completed')))
		.returning({ id: sessions.id });
	return rows.length > 0;
}

/** Delete a *completed* session (an active one is ended via the timer). Returns success. */
export async function deleteLoggedSession(id: string): Promise<boolean> {
	const rows = await db
		.delete(sessions)
		.where(and(eq(sessions.id, id), eq(sessions.state, 'completed')))
		.returning({ id: sessions.id });
	return rows.length > 0;
}
