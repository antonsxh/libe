/**
 * Form actions for planned time blocks, shared by Home (`/`), Plan (`/plan`) and the Calendar:
 * create, edit (time, length, day) and delete. A block belongs to a task and a day (`day`
 * field, default today); the span rules are `validateBlockSpan` (`#lib/timeline.ts`).
 */
import { fail } from '@sveltejs/kit';
import { isUuid } from '#lib/ids.ts';
import { isISODay, todayISO } from '#lib/dates.ts';
import { parseClock, validateBlockSpan, type BlockFormResult } from '#lib/timeline.ts';
import { i18n } from '#lib/i18n/index.ts';
import { createBlock, deleteBlock, getBlock, updateBlock } from '#lib/server/blocks.ts';
import { getTask } from '#lib/server/tasks.ts';
import { formStr } from '#lib/server/task-actions.ts';

export const sharedBlockActions = {
	/** Create a time block for a task (dialog). */
	block: async ({ request, locals }: { request: Request; locals: App.Locals }) => {
		const form = await request.formData();
		const t = i18n(locals.locale);
		const echo = {
			ok: false as const,
			intent: 'block',
			taskId: formStr(form, 'taskId'),
			start: formStr(form, 'time'),
			duration: formStr(form, 'duration'),
			day: formStr(form, 'day') || undefined
		} satisfies BlockFormResult;
		const taskId = echo.taskId;
		if (!isUuid(taskId)) return fail(400, { ...echo, errors: { time: t.errors.taskGone } });
		const task = await getTask(taskId);
		if (!task) return fail(400, { ...echo, errors: { time: t.errors.taskGone } });
		const day = echo.day ?? todayISO();
		if (!isISODay(day)) return fail(400, { ...echo, errors: { time: t.errors.blockDayInvalid } });
		const start = parseClock(form.get('time'));
		if (start === null) return fail(400, { ...echo, errors: { time: t.errors.blockStartInvalid } });
		const durationMin = Math.round(Number(form.get('duration')));
		const span = validateBlockSpan(start, Number.isFinite(durationMin) ? durationMin : NaN);
		if (!span.ok) return fail(400, { ...echo, errors: { time: t.errors[span.error] } });
		await createBlock({ taskId, day, startMin: start, endMin: span.endMin });
	},

	/** Edit an existing block (dialog): time, length and — optionally — the day. */
	blockUpdate: async ({ request, locals }: { request: Request; locals: App.Locals }) => {
		const form = await request.formData();
		const t = i18n(locals.locale);
		const echo = {
			ok: false as const,
			intent: 'blockUpdate',
			blockId: formStr(form, 'blockId'),
			start: formStr(form, 'time'),
			duration: formStr(form, 'duration'),
			day: formStr(form, 'day') || undefined
		} satisfies BlockFormResult;
		const blockId = echo.blockId;
		const existing = isUuid(blockId) ? await getBlock(blockId) : undefined;
		if (!existing) return fail(400, { ...echo, errors: { time: t.errors.blockGone } });
		const day = echo.day ?? existing.day;
		if (!isISODay(day)) return fail(400, { ...echo, errors: { time: t.errors.blockDayInvalid } });
		const start = parseClock(form.get('time'));
		if (start === null) return fail(400, { ...echo, errors: { time: t.errors.blockStartInvalid } });
		const durationMin = Math.round(Number(form.get('duration')));
		const span = validateBlockSpan(start, Number.isFinite(durationMin) ? durationMin : NaN);
		if (!span.ok) return fail(400, { ...echo, errors: { time: t.errors[span.error] } });
		await updateBlock(blockId, start, span.endMin, day);
	},

	blockDelete: async ({ request }: { request: Request }) => {
		const blockId = formStr(await request.formData(), 'blockId');
		if (isUuid(blockId)) await deleteBlock(blockId);
	}
};
