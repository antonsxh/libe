/**
 * Streaks (`#lib/streak.ts`): consecutive days that reach the daily goal, judged on all
 * completed sessions (server TZ) — Home's chip, the account menu, Review's longest streak and
 * markers; rest days from Settings bridge a gap; a running timer flips "pending" to "active"
 * (and shows a milestone) without a reload.
 *
 * Isolation: the streak depends on *every* session in the shared e2e database. Each test sets
 * the daily goal to 16 h (the maximum) so that only this spec's own 16-hour sessions qualify,
 * and removes its own tasks (sessions cascade) afterwards. The goal, the rest days and the
 * timer are global state — reset around every test (no goal, no rest days, no timer).
 */
import type { Page } from '@playwright/test';
import {
	test,
	expect,
	gotoLive,
	actionDone,
	reloadLive,
	expectNoHorizontalScroll,
	discardTimer,
	timerCmd
} from '../support/fixtures.ts';
import {
	addDays,
	createSession,
	createTask,
	loggedMinutes,
	mondayOf,
	today,
	uid,
	type Sql
} from '../support/db.ts';
import { isPhone, openSettings } from '../support/settings.ts';

const GOAL = 960; // 16 h — nothing but this spec's own sessions reaches it
const PREFIX = 'Streak e2e';

async function setStreakSettings(sql: Sql, goalMin: number | null, restDays = 0) {
	await sql`
		insert into settings (id, daily_goal_min, streak_rest_days, display_name)
		values (1, ${goalMin}, ${restDays}, null)
		on conflict (id) do update
		set daily_goal_min = excluded.daily_goal_min, streak_rest_days = excluded.streak_rest_days,
			display_name = null`;
}
const removeOwnData = (sql: Sql) => sql`delete from tasks where title like ${PREFIX + ' %'}`;

/** A task of this spec with a full 16-hour session on each day `offsets` (relative to today). */
async function qualifyingDays(sql: Sql, offsets: number[]) {
	const day = await today(sql);
	const task = await createTask(sql, { title: `${PREFIX} ${uid()}` });
	for (const off of offsets)
		await createSession(sql, {
			taskId: task.id,
			day: addDays(day, off),
			start: '00:05',
			minutes: GOAL
		});
	return { task, day };
}

/** Minutes logged today (completed sessions started today, server TZ) — Home's definition. */
async function loggedToday(sql: Sql): Promise<number> {
	const [r] = await sql`
		select coalesce(sum(${loggedMinutes(sql)}), 0)::float8 as min from sessions s
		where s.state = 'completed'
			and (s.started_at at time zone 'Europe/Berlin')::date = ${await today(sql)}::date`;
	return r.min;
}

const streakBox = (page: Page) => page.getByTestId('streak');
const chip = (page: Page) => page.getByTestId('streak-chip');
/** The nav avatar: the account menu's button (desktop/iPad) or the tab bar's link to Settings (iPhone). */
const avatar = (page: Page) =>
	page
		.getByRole('button', { name: /^Account and devices/ })
		.or(page.getByRole('link', { name: /^Account and devices/ }));
/** iPhone: the tab bar avatar links to Settings — there is no account menu. */
const phone = (page: Page) => page.viewportSize()!.width <= 720;
/** "Wednesday" for an ISO day (the weekday toggles' accessible names). */
const weekdayName = (day: string) =>
	new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(
		new Date(`${day}T12:00:00Z`)
	);

test.beforeEach(async ({ sql, api }) => {
	await discardTimer(api);
	await removeOwnData(sql);
	await setStreakSettings(sql, GOAL);
});
test.afterEach(async ({ sql, api }) => {
	await discardTimer(api);
	await removeOwnData(sql);
	await setStreakSettings(sql, null);
});

test('Home shows the current streak (pending today), menu and Review the longest @mobile', async ({
	page,
	sql
}) => {
	// Current run: the last three days; an older run of five, broken by a missed day.
	const { day } = await qualifyingDays(sql, [-1, -2, -3, -10, -11, -12, -13, -14]);

	await gotoLive(page, '/');
	await expect(streakBox(page)).toHaveAttribute('data-state', 'pending');
	await expect(chip(page)).toHaveText('3 days in a row');
	await expect(page.getByTestId('streak-hint')).toHaveText(/^Log .+ more today to keep it$/);
	// The streak is part of the header's meta line: it must fit the first screen.
	await expect(chip(page)).toBeInViewport();
	await expectNoHorizontalScroll(page);

	if (!phone(page)) {
		await avatar(page).click();
		await expect(page.getByTestId('menu-streak')).toHaveText('3 days in a row · Longest: 5 days');
		await page.keyboard.press('Escape');
	}

	// Yesterday's week: on a Monday the current one is still empty and shows no charts.
	await gotoLive(page, `/review?week=${addDays(day, -1)}`);
	await expect(page.getByTestId('longest-streak')).toHaveText('Longest streak: 5 days');
	await expectNoHorizontalScroll(page);
});

test('a rest day saved in Settings bridges a gap; seven rest days are rejected', async ({
	page,
	sql,
	console
}) => {
	console.allow(/status of 400/);
	const { day } = await qualifyingDays(sql, [-1, -3]);
	const gap = addDays(day, -2);
	const gapIndex = (new Date(`${gap}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 = Monday

	await gotoLive(page, '/');
	await expect(chip(page)).toHaveText('1 day in a row');

	const restMask = async () =>
		(await sql`select streak_rest_days from settings where id = 1`)[0].streak_rest_days;
	await gotoLive(page, '/settings#streak'); // the old anchor lands on the section
	const scope = await openSettings(page, 'rest', { navigate: isPhone(page) });
	await expect(scope.getByTestId('streak-rule')).toHaveText(
		'A day counts toward your streak once you reach your daily goal (16 h).'
	);
	/** Every tick saves the whole set at once (no Save button). */
	const tick = async (i: number) => {
		const done = actionDone(page, 'streak');
		await scope
			.locator('label', { has: page.locator(`input[name=restDay][value="${i}"]`) })
			.click();
		await done;
	};
	await tick(gapIndex);
	await expect.poll(restMask).toBe(1 << gapIndex);

	// All seven: at least one day has to count — the seventh is rejected, six stay saved.
	const others = [0, 1, 2, 3, 4, 5, 6].filter((i) => i !== gapIndex);
	for (const i of others) await tick(i);
	await expect(page.getByRole('alert')).toHaveText(
		'Pick at most 6 rest days — at least one day a week has to count.'
	);
	expect(await restMask()).toBe(0b111_1111 & ~(1 << others[5]));

	// Back to only the gap's weekday (the rejected input was echoed, so it starts at seven).
	for (const i of others) await tick(i);
	await expect(scope.getByRole('checkbox', { name: weekdayName(gap) })).toBeChecked();
	await expect.poll(restMask).toBe(1 << gapIndex);

	await reloadLive(page);
	const after = await openSettings(page, 'rest', { navigate: isPhone(page) });
	await expect(after.getByRole('checkbox', { name: weekdayName(gap) })).toBeChecked();
	await gotoLive(page, '/');
	await expect(chip(page)).toHaveText('2 days in a row');

	// Review marks the gap as a rest day between two streak days.
	await gotoLive(page, `/review?week=${gap}`);
	const mark = (d: string) => page.locator(`[data-testid=day-bar][data-day="${d}"] [data-mark]`);
	await expect(mark(gap)).toHaveAttribute('data-mark', 'rest');
	await expect(page.locator(`[data-testid=day-bar][data-day="${gap}"]`)).toHaveAccessibleName(
		/; rest day$/
	);
	for (const d of [addDays(day, -3), addDays(day, -1)])
		if (mondayOf(d) === mondayOf(gap)) await expect(mark(d)).toHaveAttribute('data-mark', 'done');
});

test('a running timer crossing the goal flips pending to active live, with the 7-day milestone', async ({
	page,
	sql,
	api
}) => {
	const { task } = await qualifyingDays(sql, [-1, -2, -3, -4, -5, -6]);
	// Today: just under the goal (other tests' time today included).
	const base = await loggedToday(sql);
	const day = await today(sql);
	await createSession(sql, {
		taskId: task.id,
		day,
		start: '00:00',
		minutes: GOAL - 5 - Math.ceil(base)
	});

	await gotoLive(page, '/');
	await expect(streakBox(page)).toHaveAttribute('data-state', 'pending');
	await expect(chip(page)).toHaveText('6 days in a row');
	await expect(page.getByTestId('streak-hint')).toHaveText(/^Log (5|6) min more today to keep it$/);

	// The running session (shifted 10 minutes back in the DB, pushed by a pause) crosses the goal.
	await timerCmd(api, { action: 'start', taskId: task.id, mode: 'focus', plannedMin: 120 });
	await sql`update sessions set started_at = started_at - interval '10 minutes' where state = 'running'`;
	await timerCmd(api, { action: 'pause' });
	await expect(streakBox(page)).toHaveAttribute('data-state', 'active');
	await expect(streakBox(page).getByRole('status')).toHaveText('7 days in a row — nice!');

	// Completing it moves the time into the server's numbers: still today, still 7.
	await timerCmd(api, { action: 'complete' });
	await expect.poll(() => loggedToday(sql)).toBeGreaterThanOrEqual(GOAL);
	await reloadLive(page);
	await expect(streakBox(page).getByRole('status')).toHaveText('7 days in a row — nice!');
	await avatar(page).click();
	await expect(page.getByTestId('menu-streak')).toHaveText('7 days in a row · Longest: 7 days');
});

test('the streak cache invalidates: past session inserts, edits and cascade deletes change it', async ({
	page,
	sql,
	api
}) => {
	// One qualifying day yesterday: the current streak is 1.
	const { task, day } = await qualifyingDays(sql, [-1]);
	await gotoLive(page, '/');
	await expect(chip(page)).toHaveText('1 day in a row');

	// Logging an *older* session (an INSERT of a completed row) extends the streak: the
	// cached base must not survive the change (the `sessions` version trigger bumps).
	await createSession(sql, {
		taskId: task.id,
		day: addDays(day, -2),
		start: '00:05',
		minutes: GOAL
	});
	await reloadLive(page);
	await expect(chip(page)).toHaveText('2 days in a row');

	// Editing a past session (an UPDATE of a completed row) can take a day away: shrinking
	// the older session to 30 minutes drops it below the goal, the streak falls back to 1.
	const [older] = await sql`
		select id from sessions s
		where s.task_id = ${task.id}
			and (s.started_at at time zone 'Europe/Berlin')::date = ${addDays(day, -2)}::date`;
	const res = await api.patch(`/api/sessions/${older.id}`, {
		data: {
			taskId: task.id,
			day: addDays(day, -2),
			start: '09:00',
			endDay: addDays(day, -2),
			end: '09:30'
		}
	});
	expect(res.ok()).toBeTruthy();
	await reloadLive(page);
	await expect(chip(page)).toHaveText('1 day in a row');

	// Deleting the task cascades to its sessions (DELETEs of completed rows): the streak resets.
	await sql`delete from tasks where id = ${task.id}`;
	await reloadLive(page);
	await expect(chip(page)).toHaveText('No streak yet');
});

test('a past day counts what was really logged: sessions add up, pauses do not count', async ({
	page,
	sql
}) => {
	const day = await today(sql);
	const task = await createTask(sql, { title: `${PREFIX} ${uid()}` });
	const log = (offset: number, start: string, minutes: number, pausedMin = 0) =>
		createSession(sql, { taskId: task.id, day: addDays(day, offset), start, minutes, pausedMin });
	// Yesterday: two halves; the second runs past midnight and still counts for its start day.
	await log(-1, '00:05', GOAL / 2);
	await log(-1, '18:00', GOAL / 2);
	// The day before: no end stored, so the logged length counts.
	const open = await log(-2, '00:05', GOAL);
	await sql`update sessions set ended_at = null where id = ${open}`;
	// Three days ago: long enough on the clock, but half of it was a pause (a wide margin: other
	// specs' sessions of that day count as well).
	await log(-3, '00:05', GOAL / 2, GOAL / 2);

	await gotoLive(page, '/');
	await expect(chip(page)).toHaveText('2 days in a row');
});

test('pausing a running timer does not bump the sessions version; completing does', async ({
	page,
	sql,
	api
}) => {
	const version = async (): Promise<number> => {
		const [r] = await sql`
			select coalesce((select version from data_versions where name = 'sessions'), 0)::int as v`;
		return r.v;
	};

	// A qualifying day yesterday: the streak base is cached, and the version is ≥ 1.
	const { task } = await qualifyingDays(sql, [-1]);
	await gotoLive(page, '/');
	await expect(chip(page)).toHaveText('1 day in a row');
	const before = await version();
	expect(before).toBeGreaterThan(0);

	// Start, pause and resume only touch the *running* row — none of it is something the
	// streak reads, so the version (and with it the cached base) must not change.
	await timerCmd(api, { action: 'start', taskId: task.id, mode: 'focus', plannedMin: 30 });
	await timerCmd(api, { action: 'pause' });
	await timerCmd(api, { action: 'resume' });
	expect(await version()).toBe(before);

	// Completing writes a completed row: the version bumps and the cache key changes.
	await timerCmd(api, { action: 'complete' });
	await expect.poll(version).toBeGreaterThan(before);
});
