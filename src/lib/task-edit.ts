/**
 * The edit-task dialog's contract: `PATCH /api/tasks/[id]` body validation (pure, returns
 * `ErrorCode`s; the endpoint translates them). Reuses the add form's title and duration rules.
 */
import type { ErrorCode } from '#lib/i18n/index.ts';
import { isUuid } from '#lib/ids.ts';
import { parseTaskDuration, validateTaskTitle } from '#lib/task-form.ts';

/** Notes (`tasks.description`) may be a few paragraphs, not a document. */
export const TASK_NOTES_MAX = 2000;
/** The quest field's value for a task without a quest (same as the pickers). */
export const EDIT_OTHER = 'other';

export type TaskEditField = 'title' | 'quest' | 'duration' | 'description';

/** Validated values; `questId` null = kind `other`. */
export interface TaskEdit {
	title: string;
	questId: string | null;
	durationMin: number | null;
	description: string;
}

/** What the dialog loads (`GET /api/tasks/[id]`) and edits. */
export interface TaskEditData {
	id: string;
	title: string;
	/** Quest id, or null for Other. */
	questId: string | null;
	durationMin: number | null;
	description: string;
}

/**
 * Body: `{ title: string, quest: uuid | 'other', duration: number | string | null,
 * description: string }`. Collects every field's error; the quest's existence/openness is
 * checked by the endpoint (it needs the DB).
 */
export function validateTaskEdit(
	body: unknown
):
	{ ok: true; value: TaskEdit } | { ok: false; errors: Partial<Record<TaskEditField, ErrorCode>> } {
	const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
	const errors: Partial<Record<TaskEditField, ErrorCode>> = {};

	const title = validateTaskTitle(typeof b.title === 'string' ? b.title : '');
	if (!title.ok) errors.title = title.error;

	let questId: string | null = null;
	if (b.quest === EDIT_OTHER) questId = null;
	else if (isUuid(b.quest)) questId = b.quest;
	else errors.quest = 'pickQuest';

	const rawDuration =
		b.duration === null || b.duration === undefined
			? ''
			: typeof b.duration === 'number' || typeof b.duration === 'string'
				? String(b.duration)
				: 'x';
	const duration = parseTaskDuration(rawDuration);
	if (!duration.ok) errors.duration = duration.error;

	const description = typeof b.description === 'string' ? b.description.trim() : '';
	if (b.description !== undefined && typeof b.description !== 'string')
		errors.description = 'invalidBody';
	else if (description.length > TASK_NOTES_MAX) errors.description = 'taskNotesTooLong';

	if (Object.keys(errors).length > 0) return { ok: false, errors };
	return {
		ok: true,
		value: {
			title: title.ok ? title.title : '',
			questId,
			durationMin: duration.ok ? duration.minutes : null,
			description
		}
	};
}
