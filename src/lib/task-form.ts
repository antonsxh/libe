/**
 * Task form contract shared by task inputs (client) and form actions (server).
 * Plain validation, no library. Generic enough for backlog, day and "other" lists.
 */

import type { ErrorCode } from '#lib/i18n/index.ts';

export const TASK_TITLE_MAX = 200;
/** A task's planned duration may not exceed a day. */
export const TASK_DURATION_MAX_MIN = 1440;

/** Shape returned by task form actions (merged into `data.form`). */
export interface TaskFormResult {
	ok?: boolean;
	intent?: string;
	taskId?: string;
	/** Scheduled day of a failed add — routes the echo to the matching day column's form. */
	day?: string;
	/** Quest chosen in a failed add (or `'other'`), so the picker can restore its selection. */
	questId?: string;
	errors?: { title?: string; duration?: string };
	title?: string;
	duration?: string;
	/** Repeat preset of a failed add (`#lib/recurrence.ts`), so the picker keeps it. */
	repeat?: string;
}

export function validateTaskTitle(
	raw: string
): { ok: true; title: string } | { ok: false; error: ErrorCode } {
	const title = raw.trim();
	if (!title) return { ok: false, error: 'taskTitleRequired' };
	if (title.length > TASK_TITLE_MAX) return { ok: false, error: 'taskTitleTooLong' };
	return { ok: true, title };
}

/** Empty → null; otherwise a whole number of minutes, `0 < x ≤ 1440`. */
export function parseTaskDuration(
	raw: string
): { ok: true; minutes: number | null } | { ok: false; error: ErrorCode } {
	const s = raw.trim();
	if (s === '') return { ok: true, minutes: null };
	const n = Number(s);
	if (!Number.isInteger(n) || n <= 0 || n > TASK_DURATION_MAX_MIN)
		return { ok: false, error: 'taskDurationInvalid' };
	return { ok: true, minutes: n };
}
