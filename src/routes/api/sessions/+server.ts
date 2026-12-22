import { error, json } from '@sveltejs/kit';
import { isISODay, todayISO } from '#lib/dates.ts';
import { isUuid } from '#lib/ids.ts';
import { validateManualLog, validateSessionSpan } from '#lib/manual-log.ts';
import { logPlannedBlock, plannedLogState } from '#lib/server/planned-log.ts';
import { createManualSession, listTaskSessionsOnDay } from '#lib/server/sessions.ts';
import { getTask, setTaskDone } from '#lib/server/tasks.ts';
import { activeSessionSpan } from '#lib/server/timer.ts';
import { i18n } from '#lib/i18n/index.ts';
import { translateErrors } from '#lib/server/errors.ts';
import type { RequestHandler } from './$types';

/**
 * `?taskId=&day=` → that task's completed sessions starting on `day` (server TZ).
 * `?blockId=` → `{ planned }`: what "Log as planned" would do for that block (`plannedLogState`).
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	const blockId = url.searchParams.get('blockId');
	if (blockId !== null) {
		const planned = isUuid(blockId) ? await plannedLogState(blockId) : null;
		if (!planned) error(404, i18n(locals.locale).errors.blockGone);
		return json({ planned });
	}
	const taskId = url.searchParams.get('taskId');
	const day = url.searchParams.get('day') ?? todayISO();
	if (!isUuid(taskId) || !isISODay(day)) error(400, i18n(locals.locale).errors.taskAndDayRequired);
	return json({ sessions: await listTaskSessionsOnDay(taskId, day) });
};

/**
 * Log time afterwards → a completed `manual` session. Three body shapes:
 * - `{ blockId }` ("Log as planned": the planned block's task and span, up to now at most;
 *   409 when the task already has time logged within the block)
 * - `{ taskId, day, start: 'HH:MM', durationMin, markDone? }` (Log-time dialog, `validateManualLog`)
 * - `{ taskId, day, start, endDay, end: 'HH:MM' }` (calendar, explicit end, `validateSessionSpan`)
 * 400 `{ ok: false, errors }` on invalid input.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	const t = i18n(locals.locale);
	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		error(400, t.errors.invalidJson);
	}
	if (body?.blockId !== undefined) {
		const blockId = body.blockId;
		const logged = isUuid(blockId)
			? await logPlannedBlock(blockId)
			: ({ ok: false, status: 400, error: 'blockGone' } as const);
		if (!logged.ok)
			return json(
				{ ok: false, errors: { form: t.errors[logged.error] } },
				{ status: logged.status }
			);
		return json({ ok: true, id: logged.id });
	}

	const taskId = body?.taskId;
	const task = isUuid(taskId) ? await getTask(taskId) : undefined;
	if (!task) return json({ ok: false, errors: { task: t.errors.taskNotFound } }, { status: 400 });

	const ctx = { now: new Date(), active: await activeSessionSpan() };
	const result =
		body.end !== undefined
			? validateSessionSpan(
					{ day: body.day, start: body.start, endDay: body.endDay, end: body.end },
					ctx
				)
			: validateManualLog({ day: body.day, start: body.start, durationMin: body.durationMin }, ctx);
	if (!result.ok)
		return json({ ok: false, errors: translateErrors(result.errors, t) }, { status: 400 });

	const id = await createManualSession({ taskId: task.id, ...result });
	if (!id) return json({ ok: false, errors: { task: t.errors.taskNotFound } }, { status: 400 });
	// `markDone` also stops a timer running on the task (its time is kept); the answer then
	// carries `stoppedMin` — the minutes the stopped session logged — for the client's notice.
	let stoppedMin: number | null = null;
	if (body.markDone === true && task.doneAt === null) stoppedMin = await setTaskDone(task.id, true);
	return json(stoppedMin === null ? { ok: true, id } : { ok: true, id, stoppedMin });
};
