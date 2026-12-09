import { error } from '@sveltejs/kit';
import { addDays, todayISO } from '#lib/dates.ts';
import { isUuid } from '#lib/ids.ts';
import { EARLIER_PARAM, QUEST_RECENT_DAYS, questSummary } from '#lib/quest-detail.ts';
import { getQuest } from '#lib/server/quests.ts';
import { updateQuestAction } from '#lib/server/quest-actions.ts';
import { questDetailTime } from '#lib/server/stats.ts';
import { ensureOccurrences } from '#lib/server/recurrence.ts';
import { addTaskAction, confirmDeleteFailure, formStr } from '#lib/server/task-actions.ts';
import {
	deleteTaskGuarded,
	getTask,
	listQuestBacklog,
	listQuestScheduled,
	moveTask,
	moveTaskToDay,
	setTaskDone
} from '#lib/server/tasks.ts';
import type { Task } from '#lib/server/db/schema.ts';
import { i18n, type Locale } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

async function loadQuest(id: string, locale: Locale) {
	if (!isUuid(id)) error(404, i18n(locale).quests.notFound);
	const quest = await getQuest(id);
	if (!quest) error(404, i18n(locale).quests.notFound);
	return quest;
}

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const quest = await loadQuest(params.id, locals.locale);
	const today = todayISO();
	await ensureOccurrences(today, today, today);
	// The recent and upcoming tasks, unless `?earlier=1` asks for the quest's whole history.
	const showEarlier = url.searchParams.get(EARLIER_PARAM) === '1';
	const since = showEarlier ? null : addDays(today, -QUEST_RECENT_DAYS);
	const [backlog, scheduled] = await Promise.all([
		listQuestBacklog(quest.id),
		listQuestScheduled(quest.id, since)
	]);
	const time = await questDetailTime(
		quest.id,
		scheduled.tasks.map((task) => task.id)
	);
	const summary = questSummary({
		weekH: time.weekH,
		quarterH: time.quarterH,
		weeklyBudgetH: quest.weeklyBudgetH,
		closed: quest.closedAt !== null,
		today
	});
	return {
		quest,
		backlog,
		scheduled: scheduled.tasks,
		/** Scheduled tasks before the shown ones (0 with `?earlier=1`). */
		earlier: scheduled.earlier,
		showEarlier,
		summary,
		loggedMs: time.byTaskMs
	};
};

/** The `taskId` of a task action, if it names a task of this quest. */
async function ownTask(form: FormData, questId: string): Promise<Task | undefined> {
	const id = formStr(form, 'taskId');
	if (!isUuid(id)) return undefined;
	const task = await getTask(id);
	return task?.questId === questId ? task : undefined;
}

type TaskEvent = { params: { id: string }; request: Request };

/** A row action on one of this quest's tasks (other ids are ignored). */
function taskAction<R = void>(run: (task: Task, form: FormData) => Promise<R>) {
	return async ({ params, request }: TaskEvent) => {
		const form = await request.formData();
		const task = await ownTask(form, params.id);
		if (task) return run(task, form);
	};
}

export const actions = {
	/** The backlog's add row: Enter / Add at the bottom, Shift+Enter at the top. */
	add: async (event) => {
		const quest = await loadQuest(event.params.id, event.locals.locale);
		return addTaskAction('add', () => ({
			ok: true,
			target: { kind: 'quest', questId: quest.id },
			day: null
		}))(event);
	},

	/** The quest dialog behind "Edit" (the same action as on Quests). */
	update: updateQuestAction,

	/** Checking off a task whose timer runs stops it; `stoppedMin` (if any) drives the notice. */
	toggle: taskAction(async (task) => {
		const stoppedMin = await setTaskDone(task.id, task.doneAt === null);
		return stoppedMin === null ? undefined : { stoppedMin };
	}),
	/** Needs `confirm=1` when the task has logged time (409 `confirmDelete` otherwise). */
	delete: taskAction(async (task, form) => {
		const res = await deleteTaskGuarded(task.id, formStr(form, 'confirm') === '1');
		if (!res.deleted) return confirmDeleteFailure(task.id, res.loggedMin);
	}),
	moveUp: taskAction((task) => moveTask(task.id, 'up')),
	moveDown: taskAction((task) => moveTask(task.id, 'down')),
	/** ⋯ Today / Tomorrow: a backlog task onto today's or tomorrow's list (server `TZ`). */
	today: taskAction((task) => moveTaskToDay(task.id, todayISO())),
	tomorrow: taskAction((task) => moveTaskToDay(task.id, addDays(todayISO(), 1)))
} satisfies Actions;
