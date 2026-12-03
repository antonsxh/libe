import { error, json } from '@sveltejs/kit';
import { isUuid } from '#lib/ids.ts';
import { getQuest, listOpenQuests } from '#lib/server/quests.ts';
import { getTask, updateTask } from '#lib/server/tasks.ts';
import { translateErrors } from '#lib/server/errors.ts';
import { validateTaskEdit, type TaskEditData } from '#lib/task-edit.ts';
import { i18n } from '#lib/i18n/index.ts';
import { bumpSeq } from '#lib/server/data-seq.ts';
import type { RequestHandler } from './$types';

/**
 * The edit dialog's data: `{ task: TaskEditData, quests: [{ id, name, color }] }` — the task's
 * editable fields plus the open quests to choose from (the task's own quest is included even
 * when it is closed, so its row stays valid). 404 for an unknown task.
 */
export const GET: RequestHandler = async ({ params, locals }) => {
	const t = i18n(locals.locale);
	if (!isUuid(params.id)) error(400, t.errors.invalidId);
	const task = await getTask(params.id);
	if (!task) error(404, t.errors.taskNotFound);
	const open = await listOpenQuests();
	const own =
		task.questId && !open.some((q) => q.id === task.questId) ? await getQuest(task.questId) : null;
	const quests = (own ? [...open, own] : open).map((q) => ({
		id: q.id,
		name: q.name,
		color: q.color
	}));
	const data: TaskEditData = {
		id: task.id,
		title: task.title,
		questId: task.questId,
		durationMin: task.durationMin,
		description: task.description
	};
	return json({ task: data, quests });
};

/**
 * Edit a task (title, quest or Other, planned minutes, notes) — body `{ title, quest:
 * uuid | 'other', duration, description }`, rules in `validateTaskEdit`. The quest must exist
 * and be open (the task's current quest may stay even when closed). Editing an occurrence of a
 * repeating task changes only that occurrence. 400 `{ ok: false, errors }` per field, 404 for an
 * unknown task, `{ ok: true, seq }` otherwise (`seq`: `server/data-seq.ts`, the optimistic
 * overlay's receipt).
 */
export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const t = i18n(locals.locale);
	if (!isUuid(params.id)) error(400, t.errors.invalidId);
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		error(400, t.errors.invalidJson);
	}
	const task = await getTask(params.id);
	if (!task) error(404, t.errors.taskNotFound);

	const result = validateTaskEdit(body);
	if (!result.ok)
		return json({ ok: false, errors: translateErrors(result.errors, t) }, { status: 400 });
	const { questId } = result.value;
	if (questId && questId !== task.questId) {
		const quest = await getQuest(questId);
		const code = !quest ? 'questNotFound' : quest.closedAt ? 'questClosed' : null;
		if (code) return json({ ok: false, errors: { quest: t.errors[code] } }, { status: 400 });
	}
	if (!(await updateTask(task.id, result.value))) error(404, t.errors.taskNotFound);
	return json({ ok: true, seq: bumpSeq() });
};
