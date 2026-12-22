import { isUuid } from '#lib/ids.ts';
import { listOpenQuests } from '#lib/server/quests.ts';
import {
	listDayTasks,
	listOpenBacklog,
	listOtherBacklog,
	listOverdue,
	moveTaskToDay
} from '#lib/server/tasks.ts';
import {
	addTaskAction,
	formStr,
	optionalQuestTarget,
	sharedTaskActions
} from '#lib/server/task-actions.ts';
import { listFeedEvents } from '#lib/server/calendar-feeds.ts';
import { feedSeq } from '#lib/server/timer-hub.ts';
import { serverTimeZone } from '#lib/server/calendar.ts';
import { listDayBlocks } from '#lib/server/blocks.ts';
import { sharedBlockActions } from '#lib/server/block-actions.ts';
import { loggedByTask, weekHours } from '#lib/server/stats.ts';
import { ensureOccurrencesOnce } from '#lib/server/recurrence.ts';
import { createQuestAction } from '#lib/server/quest-actions.ts';
import { doneLast } from '#lib/ordering.ts';
import { addDays, todayISO, formatDayLabel, minuteOfDay } from '#lib/dates.ts';
import { i18n, intlLocale } from '#lib/i18n/index.ts';
import { greetingPart } from '#lib/profile.ts';
import { dataSeq, stampedAll } from '#lib/server/data-seq.ts';
import { OVERDUE_ALL_PARAM, OVERDUE_LOAD } from '#lib/overdue.ts';
import type { Actions, PageServerLoad } from './$types';

export const load = (async ({ url, locals }) => {
	// Before the first query, like the data sequence: these feed events are at least that new.
	const feeds = feedSeq();
	// Before the first query: mutations up to here are in this data (`server/data-seq.ts`).
	const seq = dataSeq();
	const day = todayISO();
	const intl = intlLocale(locals.locale);
	// Today's occurrences of repeating tasks must exist before the task lists are read; the
	// other queries don't wait for them.
	const ensured = ensureOccurrencesOnce(locals, day, day, day);
	const afterEnsure = <T>(read: () => Promise<T>) => ensured.then(read);

	const [
		quests_,
		questTasksAll,
		otherTasksAll,
		backlog,
		otherBacklog,
		blocks,
		weekH,
		overdue,
		feedEvents
	] = await Promise.all([
		listOpenQuests(),
		afterEnsure(() => listDayTasks(day, 'quest')),
		afterEnsure(() => listDayTasks(day, 'other')),
		listOpenBacklog(),
		listOtherBacklog(),
		listDayBlocks(day),
		weekHours(),
		// The most recent overdue tasks (`?overdue=all`: every one) — Home shows a few.
		afterEnsure(() =>
			listOverdue(day, {
				limit: url.searchParams.get(OVERDUE_ALL_PARAM) === 'all' ? null : OVERDUE_LOAD
			})
		),
		// Subscribed calendars (#46): shown read-only in the daily plan.
		listFeedEvents(day, day, serverTimeZone())
	]);

	// Logged time only of the rows Home shows with it (today's two lists).
	const byTaskMs = await loggedByTask([...questTasksAll, ...otherTasksAll].map((t) => t.id));

	// `?q=<id>,<id>` — a *proper subset* of the open quest ids filters the quest
	// column; none or all checked means "no filter" (the client removes the param).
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
	const filter = questFilter; // keep TS happy inside closures

	const questSplit = doneLast(
		filter
			? questTasksAll.filter((t) => t.questId !== null && filter.has(t.questId))
			: questTasksAll
	);
	const otherSplit = doneLast(otherTasksAll);
	/** `?hideDone=1` hides the done rows of the whole "Today" list. */
	const withDone = <T>(split: { open: T[]; done: T[] }) =>
		hideDone ? split.open : split.open.concat(split.done);
	const weekBudgetMin = quests_.reduce((sum, quest) => sum + (quest.weeklyBudgetH ?? 0) * 60, 0);

	return {
		/** Data sequence at load start — the optimistic overlay drops what this data contains. */
		seq,
		title: formatDayLabel(day, { weekday: 'long', month: 'long', day: 'numeric' }, intl),
		dayLabel: formatDayLabel(day, { month: 'short', day: 'numeric' }, intl),
		day,
		/** Server's minutes-of-day for the timeline "now" line (client refreshes it). */
		now: minuteOfDay(),
		/** Part of the day for the greeting — server clock and `TZ`, like "today". */
		greeting: greetingPart(Math.floor(minuteOfDay() / 60)),
		weekMin: Math.round(weekH * 60),
		weekBudgetMin,
		byTaskMs,
		quests: quests_,
		/** Quests matching `?q=` — the add row's picker (plus Other). */
		visibleQuests: filter ? quests_.filter((quest) => filter.has(quest.id)) : quests_,
		questFilter: filter ? [...filter] : null,
		/** Today's tasks, unfiltered — the "All done" rule (`isAllDone`) ignores `?q=` / `?hideDone=`. */
		dayCounts: {
			total: questTasksAll.length + otherTasksAll.length,
			open: [...questTasksAll, ...otherTasksAll].filter((t) => !t.doneAt).length
		},
		/** Today's two stored lists (open first); the page merges them into one (`mergeDayLists`). */
		questTasks: withDone(questSplit),
		otherTasks: withDone(otherSplit),
		hideDone,
		backlog,
		/** "Other" tasks without a day (shown as their own group in the backlog card). */
		otherBacklog,
		/** Open tasks planned before today (`#lib/overdue.ts`), most recent day first. */
		overdue,
		blocks,
		/** Today's events of the subscribed calendars (read-only in the daily plan). */
		feedEvents,
		/** Their copy: the page reloads its data when the stream names a newer one. */
		feedSeq: feeds,
		timeZone: serverTimeZone()
	};
}) satisfies PageServerLoad;

/** Every action answers `{ seq }` on success (`stampedAll`) — the optimistic overlay's receipt. */
export const actions = stampedAll({
	...sharedTaskActions,

	/** "Create your first quest" (Home without open quests) — the same action as on Quests. */
	create: createQuestAction,

	/**
	 * Home's one add row: a task on today's list — quest work for the picked quest, or Other
	 * (`questId = 'other'`, also the only choice without open quests); `pos` = top|bottom.
	 */
	add: addTaskAction('add', async (form) => {
		const res = await optionalQuestTarget(String(form.get('questId') ?? ''));
		return res.ok
			? { ok: true, target: res.target, day: todayISO() }
			: { ok: false, errors: { title: res.error } };
	}),

	/** Add a task to the backlog (no day): a quest's, or `other` (also without any quest). */
	addBacklog: addTaskAction('addBacklog', async (form) => {
		const res = await optionalQuestTarget(String(form.get('questId') ?? ''));
		return res.ok
			? { ok: true, target: res.target, day: null }
			: { ok: false, errors: { title: res.error } };
	}),

	/** Backlog button on "→ Today": schedule a backlog task onto today. */
	today: async ({ request }) => {
		const raw = formStr(await request.formData(), 'taskId');
		if (isUuid(raw)) await moveTaskToDay(raw, todayISO());
	},

	/** Move a scheduled task of today to tomorrow. */
	toTomorrow: async ({ request }) => {
		const raw = formStr(await request.formData(), 'taskId');
		if (isUuid(raw)) await moveTaskToDay(raw, addDays(todayISO(), 1));
	},
	...sharedBlockActions
}) satisfies Actions;
