/**
 * Form-action helpers shared by the Home (`/`) and Plan (`/plan`) task lists:
 * simple id-based mutations (toggle, ↑/↓, backlog, delete) and a factory for the
 * "add task" actions so both pages validate and echo input the same way.
 */
import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { isUuid } from '#lib/ids.ts';
import { db } from '#lib/server/db/index.ts';
import { quests } from '#lib/server/db/schema.ts';
import {
	createTask,
	deleteTaskGuarded,
	getTask,
	moveTask,
	moveTaskToDay,
	rescheduleOverdue,
	setTaskDone,
	type TaskTarget
} from '#lib/server/tasks.ts';
import { createRepeatingTask, stopRepeating } from '#lib/server/recurrence.ts';
import { parseTaskDuration, validateTaskTitle } from '#lib/task-form.ts';
import { parseRepeatPreset, presetRule } from '#lib/recurrence.ts';
import { overdueTargetDay, parseOverdueSelection, parseOverdueTarget } from '#lib/overdue.ts';
import { todayISO } from '#lib/dates.ts';
import { i18n, type ErrorCode, type Locale } from '#lib/i18n/index.ts';

export function formStr(form: FormData, name: string): string {
	return String(form.get(name) ?? '');
}

/** Echo the submitted values on failure so the form can re-show them. */
export function taskEcho(action: string, form: FormData) {
	return {
		ok: false as const,
		intent: action,
		title: formStr(form, 'title'),
		duration: formStr(form, 'duration'),
		repeat: formStr(form, 'repeat') || undefined,
		// Empty string fields become undefined so add-form echoes can match their column.
		day: formStr(form, 'day') || undefined,
		questId: formStr(form, 'questId') || undefined
	};
}

/** Read and UUID-validate the `taskId` field of a request. */
export async function taskIdFrom(request: Request): Promise<string | null> {
	const raw = formStr(await request.formData(), 'taskId');
	return isUuid(raw) ? raw : null;
}

/** `questId` must be a UUID of an existing quest. */
export async function requireQuestTarget(
	questId: string
): Promise<{ ok: true; target: TaskTarget } | { ok: false; error: ErrorCode }> {
	if (!isUuid(questId)) return { ok: false, error: 'pickQuest' };
	const quest = await db.query.quests.findFirst({ where: eq(quests.id, questId) });
	return quest
		? { ok: true, target: { kind: 'quest', questId } }
		: { ok: false, error: 'questNotFound' };
}

/**
 * Like {@link requireQuestTarget}, but `'other'`/empty selects kind `other` (Home's add row, Plan,
 * backlogs).
 */
export async function optionalQuestTarget(
	questId: string
): Promise<{ ok: true; target: TaskTarget } | { ok: false; error: ErrorCode }> {
	if (questId === '' || questId === 'other') return { ok: true, target: { kind: 'other' } };
	return requireQuestTarget(questId);
}

/** Validated add target; `day` null = backlog. Returned by the `resolve` callback. */
export type AddResolution =
	| { ok: true; target: TaskTarget; day: string | null }
	| { ok: false; errors: { title?: ErrorCode; duration?: ErrorCode } };

/**
 * Build an "add task" action: validates title/duration, the `pos` field (top|bottom) and
 * `repeat` (a `RepeatPreset`, `#lib/recurrence.ts`; empty = once), then delegates target/day
 * resolution (page-specific) and inserts via `createTask` — or, for a repeating task on a day,
 * `createRepeatingTask` (a backlog add ignores `repeat`). Errors go back translated
 * (`locals.locale`).
 */
export function addTaskAction(
	intent: string,
	resolve: (form: FormData) => AddResolution | Promise<AddResolution>
) {
	return async ({ request, locals }: { request: Request; locals: { locale: Locale } }) => {
		const form = await request.formData();
		const echo = taskEcho(intent, form);
		const t = i18n(locals.locale);
		const text = (code: ErrorCode | undefined) => (code ? t.errors[code] : undefined);
		const title = validateTaskTitle(formStr(form, 'title'));
		const duration = parseTaskDuration(formStr(form, 'duration'));
		const repeat = parseRepeatPreset(form.get('repeat'));
		if (!title.ok || !duration.ok || !repeat)
			return fail(400, {
				...echo,
				errors: {
					title: text(title.ok ? (repeat ? undefined : 'repeatInvalid') : title.error),
					duration: text(duration.ok ? undefined : duration.error)
				}
			});
		const res = await resolve(form);
		if (!res.ok)
			return fail(400, {
				...echo,
				errors: { title: text(res.errors.title), duration: text(res.errors.duration) }
			});
		const position = form.get('pos') === 'top' ? 'top' : 'bottom';
		const rule = res.day ? presetRule(repeat, res.day) : null;
		// The id an optimistic row already has (`addMutation`).
		const id = form.get('id');
		const input = {
			id: isUuid(id) ? id : undefined,
			title: title.title,
			durationMin: duration.minutes
		};
		const task =
			rule && res.day
				? await createRepeatingTask(res.target, input, res.day, rule, position)
				: await createTask(res.target, { ...input, day: res.day }, position);
		return { id: task.id };
	};
}

/**
 * Check / uncheck a task. `done` (1|0) is the state the tap asked for — the row renders it as
 * the opposite of what it shows — so two quick taps (or a retried request) never flip twice;
 * without it (an old form) the task's current state flips. Checking a task whose timer runs
 * stops it (`setTaskDone`); the success data then carries `stoppedMin` — the minutes the
 * stopped session logged — so the client can say the timer was stopped.
 */
export async function toggleTaskAction({ request }: { request: Request }) {
	const form = await request.formData();
	const raw = formStr(form, 'taskId');
	const wanted = formStr(form, 'done');
	if (!isUuid(raw)) return;
	const answer = async (done: boolean) => {
		const stoppedMin = await setTaskDone(raw, done);
		return stoppedMin === null ? undefined : { stoppedMin };
	};
	if (wanted === '1' || wanted === '0') return answer(wanted === '1');
	const task = await getTask(raw);
	if (task) return answer(task.doneAt === null);
}

export async function moveUpTaskAction({ request }: { request: Request }) {
	const id = await taskIdFrom(request);
	if (id) await moveTask(id, 'up');
}

export async function moveDownTaskAction({ request }: { request: Request }) {
	const id = await taskIdFrom(request);
	if (id) await moveTask(id, 'down');
}

export async function toBacklogTaskAction({ request }: { request: Request }) {
	const id = await taskIdFrom(request);
	if (id) await moveTaskToDay(id, null);
}

/** The 409 answer of a delete that needs `confirm=1` — the row shows "N min logged will go too". */
export function confirmDeleteFailure(taskId: string, loggedMin: number) {
	return fail(409, {
		ok: false as const,
		intent: 'deleteTask',
		code: 'confirmDelete' as const,
		taskId,
		loggedMin
	});
}

/**
 * Delete a task. A task with logged time (sessions cascade with it) is only deleted when the
 * form carries `confirm=1`; otherwise the answer is a 409 `confirmDelete` with its `loggedMin`.
 */
export async function deleteTaskAction({ request }: { request: Request }) {
	const form = await request.formData();
	const raw = formStr(form, 'taskId');
	if (!isUuid(raw)) return;
	const res = await deleteTaskGuarded(raw, formStr(form, 'confirm') === '1');
	if (!res.deleted) return confirmDeleteFailure(raw, res.loggedMin);
}

/** A row's "Stop repeating" (`stopRepeating`): this occurrence stays, later untouched ones go. */
export async function stopRepeatAction({ request }: { request: Request }) {
	const id = await taskIdFrom(request);
	if (id) await stopRepeating(id);
}

/**
 * Overdue tasks → `to` (today | tomorrow): `all=1` (every overdue task — "All to today"), or
 * one or more `taskId` fields (a row's "Today" / "Tomorrow"). Invalid input does nothing;
 * tasks that are no longer overdue stay where they are (`rescheduleOverdue`).
 */
export async function overdueToAction({ request }: { request: Request }) {
	const form = await request.formData();
	const to = parseOverdueTarget(form.get('to'));
	const selection = parseOverdueSelection(form.get('all') === '1', form.getAll('taskId'));
	if (!to || !selection) return;
	const today = todayISO();
	await rescheduleOverdue(selection, overdueTargetDay(to, today), today);
}

/** Actions with identical behaviour on every task list page. */
export const sharedTaskActions = {
	overdueTo: overdueToAction,
	toggle: toggleTaskAction,
	moveUp: moveUpTaskAction,
	moveDown: moveDownTaskAction,
	toBacklog: toBacklogTaskAction,
	deleteTask: deleteTaskAction,
	stopRepeat: stopRepeatAction
};
