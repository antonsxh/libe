import {
	isISODay,
	weekDays,
	addDays,
	startOfWeek,
	todayISO,
	formatDayLabel,
	weekMonthLabel,
	weekRangeLabel
} from '#lib/dates.ts';
import { isUuid } from '#lib/ids.ts';
import { listOpenQuests } from '#lib/server/quests.ts';
import {
	getTask,
	listOpenBacklog,
	listOtherBacklog,
	listOverdue,
	listWeekTasks,
	moveTaskTo,
	moveTaskToDay
} from '#lib/server/tasks.ts';
import {
	addTaskAction,
	formStr,
	optionalQuestTarget,
	sharedTaskActions
} from '#lib/server/task-actions.ts';
import { doneLast } from '#lib/ordering.ts';
import { ensureOccurrences } from '#lib/server/recurrence.ts';
import { i18n } from '#lib/i18n/index.ts';
import { sharedBlockActions } from '#lib/server/block-actions.ts';
import { dataSeq, stampedAll } from '#lib/server/data-seq.ts';
import { OVERDUE_ALL_PARAM, OVERDUE_LOAD } from '#lib/overdue.ts';
import type { Actions, PageServerLoad } from './$types';

export const load = (async ({ url, locals }) => {
	// Before the first query: mutations up to here are in this data (`server/data-seq.ts`).
	const seq = dataSeq();
	const t = i18n(locals.locale);
	// `?week=YYYY-MM-DD` — any day of the desired week (normalised to its Monday);
	// invalid or missing → the current week.
	const weekParam = url.searchParams.get('week');
	const today = todayISO();
	const weekMonday = isISODay(weekParam) ? startOfWeek(weekParam) : startOfWeek(today);
	const days = weekDays(weekMonday);
	// This week's occurrences of repeating tasks from today on (past days are never back-filled).
	// The task lists wait for them; the quests and the backlogs don't.
	const ensured = ensureOccurrences(weekMonday, addDays(weekMonday, 6), today);

	const [quests_, weekTasks, questBacklog, otherBacklog, overdue] = await Promise.all([
		listOpenQuests(),
		ensured.then(() => listWeekTasks(weekMonday)),
		listOpenBacklog(),
		listOtherBacklog(),
		// The most recent overdue tasks (`?overdue=all`: every one) and those of the shown week,
		// whose cards are marked.
		ensured.then(() =>
			listOverdue(today, {
				limit: url.searchParams.get(OVERDUE_ALL_PARAM) === 'all' ? null : OVERDUE_LOAD,
				within: { from: weekMonday, to: addDays(weekMonday, 6) }
			})
		)
	]);

	// `?q=` — same semantics as Home: a proper subset of open quest ids filters the
	// quest cards of every column and the backlog's quest groups.
	const allIds = new Set(quests_.map((q) => q.id));
	let questFilter: Set<string> | null = null;
	const q = url.searchParams.get('q');
	if (q !== null) {
		const ids = q.split(',').filter((id) => id.length > 0);
		if (ids.length > 0 && ids.length < allIds.size && ids.every((id) => allIds.has(id))) {
			questFilter = new Set(ids);
		}
	}
	const hideDone = url.searchParams.get('hideDone') === '1';

	// `?other=2026-11-16,2026-11-18` — days whose "Other" zone is expanded. Kept in the
	// URL so it survives reloads and works without JS.
	const otherDays = new Set(
		(url.searchParams.get('other') ?? '').split(',').filter((d) => isISODay(d))
	);

	const visibleQuests = questFilter
		? quests_.filter((quest) => questFilter!.has(quest.id))
		: quests_;

	/** Tasks planned on a day of this week (any quest, done or not, unfiltered). */
	const weekPlanned = weekTasks.length;

	const columns = days.map((day) => {
		const dayTasks = weekTasks.filter((t) => t.day === day);
		const questSplit = doneLast(
			dayTasks.filter(
				(t) =>
					t.kind === 'quest' && (!questFilter || (t.questId !== null && questFilter.has(t.questId)))
			)
		);
		const otherSplit = doneLast(dayTasks.filter((t) => t.kind === 'other'));
		return {
			day,
			weekday: formatDayLabel(day, { weekday: 'short' }, t.intl),
			dayNum: Number(day.slice(8, 10)),
			isToday: day === today,
			isPast: day < today,
			questTasks: questSplit.open,
			questDone: hideDone ? [] : questSplit.done,
			otherTasks: otherSplit.open,
			otherDone: hideDone ? [] : otherSplit.done,
			otherOpen: otherDays.has(day)
		};
	});

	// Backlog grouped per open quest (quest order, then list order) plus the "Other" backlog;
	// `?q=` drops quest groups, `?hideDone=1` hides finished rows. Empty groups stay in the data
	// (a task may be moved into one optimistically); the page shows only the filled ones
	// (`overlayPlan`, `#lib/optimistic-views.ts`), which also counts the open ones.
	const group = (key: string, name: string, color: string | null, list: typeof otherBacklog) => {
		const split = doneLast(list);
		return { key, name, color, open: split.open, done: hideDone ? [] : split.done };
	};
	const backlogGroups = [
		...quests_
			.filter((quest) => !questFilter || questFilter.has(quest.id))
			.map((quest) =>
				group(
					quest.id,
					quest.name,
					quest.color,
					questBacklog.filter((t) => t.questId === quest.id)
				)
			),
		group('other', t.common.other, null, otherBacklog)
	];

	return {
		/** Data sequence at load start — the optimistic overlay drops what this data contains. */
		seq,
		weekMonday,
		today,
		/** Phones, under the title: "November 2026". */
		monthLabel: weekMonthLabel(weekMonday, t.intl),
		/** Board toolbar: "Nov 23 – 29". */
		rangeLabel: weekRangeLabel(weekMonday, t.intl),
		columns,
		weekPlanned,
		backlogGroups,
		/** Open tasks planned before today, of any week (`#lib/overdue.ts`): the rail's top group. */
		overdue,
		quests: quests_,
		visibleQuests,
		questFilter: questFilter ? [...questFilter] : null,
		hideDone
	};
}) satisfies PageServerLoad;

/** `taskId` of a menu form, validated. */
async function menuTaskId(request: Request): Promise<string | null> {
	const id = formStr(await request.formData(), 'taskId');
	return isUuid(id) ? id : null;
}

/** Every action answers `{ seq }` on success (`stampedAll`) — the optimistic overlay's receipt. */
export const actions: Actions = stampedAll({
	...sharedTaskActions,
	...sharedBlockActions,

	/** Add a task to a day (its list's add row). `questId` may be `'other'`/empty → kind `other`. */
	add: addTaskAction('add', async (form) => {
		const day = formStr(form, 'day');
		if (!isISODay(day)) return { ok: false, errors: { title: 'unknownDay' } };
		const target = await optionalQuestTarget(formStr(form, 'questId'));
		return target.ok
			? { ok: true, target: target.target, day }
			: { ok: false, errors: { title: target.error } };
	}),

	/** Add a task to the backlog (backlog column): a quest's, or `other`. */
	addBacklog: addTaskAction('addBacklog', async (form) => {
		const target = await optionalQuestTarget(formStr(form, 'questId'));
		return target.ok
			? { ok: true, target: target.target, day: null }
			: { ok: false, errors: { title: target.error } };
	}),

	/**
	 * Drag & drop (and backlog "Move to today"): `day` ('' = backlog), `beforeId`
	 * ('' or unknown = append at the end of the target list).
	 */
	moveTo: async ({ request }) => {
		const form = await request.formData();
		const taskId = formStr(form, 'taskId');
		const dayRaw = formStr(form, 'day');
		const beforeRaw = formStr(form, 'beforeId');
		if (!isUuid(taskId) || (dayRaw !== '' && !isISODay(dayRaw))) return;
		await moveTaskTo(taskId, dayRaw === '' ? null : dayRaw, isUuid(beforeRaw) ? beforeRaw : null);
	},

	/** Menu "Move to previous day". */
	prevDay: async ({ request }) => {
		const id = await menuTaskId(request);
		const task = id ? await getTask(id) : undefined;
		if (task?.day) await moveTaskToDay(task.id, addDays(task.day, -1));
	},

	/** Menu "Move to next day". */
	nextDay: async ({ request }) => {
		const id = await menuTaskId(request);
		const task = id ? await getTask(id) : undefined;
		if (task?.day) await moveTaskToDay(task.id, addDays(task.day, 1));
	}
});
