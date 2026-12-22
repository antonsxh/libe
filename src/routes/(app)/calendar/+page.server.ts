import {
	addDays,
	formatDayLabel,
	isISODay,
	startOfWeek,
	todayISO,
	weekDays,
	weekMonthLabel,
	weekRangeLabel
} from '#lib/dates.ts';
import { listWeekBlocks } from '#lib/server/blocks.ts';
import { listFeedEvents } from '#lib/server/calendar-feeds.ts';
import { feedSeq } from '#lib/server/timer-hub.ts';
import { listWeekSessions, serverTimeZone } from '#lib/server/calendar.ts';
import { listOpenQuests } from '#lib/server/quests.ts';
import { intlLocale } from '#lib/i18n/index.ts';
import { sharedBlockActions } from '#lib/server/block-actions.ts';
import type { Actions, PageServerLoad } from './$types';

export const load = (async ({ url, locals }) => {
	// Before the first query, like the data sequence: these feed events are at least that new.
	const feeds = feedSeq();
	const intl = intlLocale(locals.locale);
	// `?week=YYYY-MM-DD` — any day of the desired week (normalised to its Monday);
	// invalid or missing → the current week. `?plan=1` overlays the week's planned blocks.
	const weekParam = url.searchParams.get('week');
	const today = todayISO();
	const weekMonday = isISODay(weekParam) ? startOfWeek(weekParam) : startOfWeek(today);
	const showPlan = url.searchParams.get('plan') === '1';

	const [sessions, quests_, blocks, feedEvents] = await Promise.all([
		listWeekSessions(weekMonday),
		listOpenQuests(),
		showPlan ? listWeekBlocks(weekMonday) : Promise.resolve([]),
		// Subscribed calendars (#46, Settings → Calendars).
		listFeedEvents(weekMonday, addDays(weekMonday, 6), serverTimeZone())
	]);

	return {
		weekMonday,
		today,
		timeZone: serverTimeZone(),
		/** Server clock at render time (first paint of the now line / live entry). */
		now: Date.now(),
		rangeLabel: weekRangeLabel(weekMonday, intl),
		/** Phones, over the day strip: "November 2026". */
		monthLabel: weekMonthLabel(weekMonday, intl),
		days: weekDays(weekMonday).map((day) => ({
			day,
			weekday: formatDayLabel(day, { weekday: 'short' }, intl),
			dayNum: Number(day.slice(8, 10)),
			label: formatDayLabel(day, { weekday: 'short', month: 'short', day: 'numeric' }, intl),
			isToday: day === today
		})),
		sessions,
		blocks,
		feedEvents,
		/** Their copy: the page reloads its data when the stream names a newer one. */
		feedSeq: feeds,
		showPlan,
		/** Sum of the open quests' weekly budgets (header progress bar). */
		budgetMin: quests_.reduce((sum, q) => sum + (q.weeklyBudgetH ?? 0) * 60, 0)
	};
}) satisfies PageServerLoad;

/** Planned blocks ("Show plan"): edit, move and delete from the Calendar. */
export const actions: Actions = { ...sharedBlockActions };
