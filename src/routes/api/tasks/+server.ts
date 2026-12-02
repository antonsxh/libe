import { error, json } from '@sveltejs/kit';
import { isISODay, startOfWeek, todayISO } from '#lib/dates.ts';
import { parseQuickAdd } from '#lib/quick-add.ts';
import { validateTaskTitle } from '#lib/task-form.ts';
import { listPickTasks } from '#lib/server/calendar.ts';
import { listOpenQuests } from '#lib/server/quests.ts';
import { createTask } from '#lib/server/tasks.ts';
import { i18n } from '#lib/i18n/index.ts';
import type { RequestHandler } from './$types';

/**
 * `?day=` (default today) → `{ tasks }` to log time against around that day: the Calendar's
 * picker list for its week (`listPickTasks`). Used by "Log time…" without a given task.
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	const day = url.searchParams.get('day') ?? todayISO();
	if (!isISODay(day)) error(400, i18n(locals.locale).errors.unknownDay);
	return json(
		{ tasks: await listPickTasks(startOfWeek(day)) },
		{ headers: { 'cache-control': 'no-store' } }
	);
};

/**
 * Capture a task — the command palette's "Add task: …". Body `{ text, to: 'today' | 'backlog' }`;
 * `text` may end in `@quest` (an open quest's name or its start, `parseQuickAdd`), otherwise the
 * task is "Other". Appends at the bottom of its list → `{ id, title, quest }` (201). 400 on
 * anything else.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	const t = i18n(locals.locale);
	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		error(400, t.errors.invalidJson);
	}
	if (typeof body?.text !== 'string' || (body.to !== 'today' && body.to !== 'backlog'))
		error(400, t.errors.invalidBody);
	const quests = await listOpenQuests();
	const { title: rawTitle, quest } = parseQuickAdd(body.text, quests);
	const checked = validateTaskTitle(rawTitle);
	if (!checked.ok) error(400, t.errors[checked.error]);
	const task = await createTask(quest ? { kind: 'quest', questId: quest.id } : { kind: 'other' }, {
		title: checked.title,
		day: body.to === 'today' ? todayISO() : null
	});
	return json({ id: task.id, title: task.title, quest: quest?.name ?? null }, { status: 201 });
};
