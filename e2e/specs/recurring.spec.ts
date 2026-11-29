/**
 * Repeating tasks (`task_series`, `#lib/recurrence.ts`): added from a day's add row with a
 * repeat choice; each occurrence is an ordinary task row, created once its day is shown
 * (never twice, never before today, never again after a delete); "Stop repeating" ends the
 * series and removes the later untouched occurrences; a missed occurrence stops being overdue
 * once a later one is due.
 *
 * Every series made here is deleted afterwards with all its occurrences: a daily series left
 * behind would add tasks to every later test's Home.
 */
import type { Locator, Page } from '@playwright/test';
import { test, expect, gotoLive, actionDone, reloadLive } from '../support/fixtures.ts';
import { addDays, createQuest, mondayOf, today, uid, type Sql } from '../support/db.ts';

const made: string[] = [];
test.afterEach(async ({ sql }) => {
	for (const id of made) {
		await sql`delete from tasks where series_id in (select id from task_series where title like ${`% ${id}`})`;
		await sql`delete from task_series where title like ${`% ${id}`}`;
		await sql`update quests set closed_at = now() where name like ${`% ${id}`}`;
	}
	made.length = 0;
});
function newId() {
	const id = uid();
	made.push(id);
	return id;
}

const addForm = (page: Page) => page.locator('form.add[data-intent=add]');
const row = (scope: Locator | Page, title: string) => scope.locator('li.task', { hasText: title });
const column = (page: Page, day: string) => page.locator(`.col[data-day="${day}"]`);

async function occurrences(sql: Sql, title: string) {
	const rows = await sql`
		select t.day, t.occurrence_day from tasks t join task_series s on s.id = t.series_id
		where s.title = ${title} order by t.occurrence_day`;
	return rows.map((r) => r.occurrence_day as string);
}

/** A series written straight into the DB, with its first occurrence on `start` (not done). */
async function seedSeries(sql: Sql, title: string, questId: string, rule: string, start: string) {
	const [s] = await sql`
		insert into task_series (kind, quest_id, title, recurrence_rule, start_day)
		values ('quest', ${questId}, ${title}, ${rule}, ${start}) returning id`;
	await sql`
		insert into tasks (kind, quest_id, title, day, series_id, occurrence_day, sort_order)
		values ('quest', ${questId}, ${title}, ${start}, ${s.id}, ${start}, -1000)`;
}

test('Home adds a daily task; Plan shows it on every day of next week, once — after a reload too', async ({
	page,
	sql
}) => {
	const id = newId();
	const day = await today(sql);
	const quest = await createQuest(sql, { name: `Habit ${id}` });
	const title = `Stretch ${id}`;

	await gotoLive(page, '/');
	const form = addForm(page);
	await form.getByPlaceholder('Add a task…').fill(title);
	await form.getByRole('button', { name: 'Choose quest' }).click();
	await page.getByRole('menuitemradio', { name: quest.name, exact: true }).click();
	await form.getByRole('button', { name: 'Repeat: Never (change)' }).click();
	await page.getByRole('menuitemradio', { name: 'Every day' }).click();
	const done = actionDone(page, 'add');
	await form.getByRole('button', { name: 'Add', exact: true }).click();
	await done;

	const [series] =
		await sql`select recurrence_rule, start_day, end_day from task_series where title = ${title}`;
	expect(series).toEqual({ recurrence_rule: 'FREQ=DAILY', start_day: day, end_day: null });
	expect(await occurrences(sql, title)).toEqual([day]);
	await reloadLive(page);
	await expect(row(page.getByTestId('today-list'), title)).toContainText(quest.name);
	await expect(
		row(page.getByTestId('today-list'), title).getByText('Repeats: Every day')
	).toBeAttached();

	const next = addDays(mondayOf(day), 7);
	await gotoLive(page, `/plan?week=${next}`);
	for (let i = 0; i < 7; i++)
		await expect(row(column(page, addDays(next, i)), title)).toHaveCount(1);
	await reloadLive(page);
	for (let i = 0; i < 7; i++)
		await expect(row(column(page, addDays(next, i)), title)).toHaveCount(1);
	const days = await occurrences(sql, title);
	expect(days).toHaveLength(new Set(days).size);
	expect(days.slice(-7)).toEqual(Array.from({ length: 7 }, (_, i) => addDays(next, i)));
});

test('a deleted occurrence stays deleted; "Stop repeating" removes the later ones', async ({
	page,
	sql
}) => {
	const id = newId();
	const day = await today(sql);
	const quest = await createQuest(sql, { name: `Habit ${id}` });
	const title = `Read ${id}`;
	await seedSeries(sql, title, quest.id, 'FREQ=DAILY', day);
	const next = addDays(mondayOf(day), 7);
	const wed = addDays(next, 2);

	await gotoLive(page, `/plan?week=${next}`);
	const wedRow = row(column(page, wed), title);
	await wedRow.getByRole('button', { name: `Actions for ${title}` }).click();
	let done = actionDone(page, 'deleteTask');
	await page.getByRole('menuitem', { name: 'Delete' }).click();
	await done;
	await reloadLive(page);
	await expect(row(column(page, wed), title)).toHaveCount(0);
	await expect(row(column(page, addDays(wed, 1)), title)).toHaveCount(1);
	expect(await occurrences(sql, title)).not.toContain(wed);
	const [{ skipped_days }] = await sql`select skipped_days from task_series where title = ${title}`;
	expect(skipped_days).toEqual([wed]);

	// Stop on Monday's occurrence: Monday stays, Tuesday… go, nothing new appears.
	await row(column(page, next), title)
		.getByRole('button', { name: `Actions for ${title}` })
		.click();
	done = actionDone(page, 'stopRepeat');
	await page.getByRole('menuitem', { name: 'Stop repeating' }).click();
	await done;
	await reloadLive(page);
	await expect(row(column(page, next), title)).toHaveCount(1);
	for (let i = 1; i < 7; i++)
		await expect(row(column(page, addDays(next, i)), title)).toHaveCount(0);
	await expect(row(column(page, next), title).getByText(/^Repeats:/)).toHaveCount(0);
	expect((await occurrences(sql, title)).at(-1)).toBe(next);
	const [{ end_day }] = await sql`select end_day from task_series where title = ${title}`;
	expect(end_day).toBe(next);
	await gotoLive(page, `/plan?week=${addDays(next, 7)}`);
	await expect(row(page, title)).toHaveCount(0);
});

test('a missed occurrence is overdue until the next one is due', async ({ page, sql }) => {
	const id = newId();
	const day = await today(sql);
	const quest = await createQuest(sql, { name: `Habit ${id}` });
	// Weekly from a week ago: today's occurrence supersedes it. Weekly from three days ago:
	// the next one is four days away, so the missed one stays overdue.
	const superseded = `Weekly review ${id}`;
	const missed = `Water plants ${id}`;
	await seedSeries(sql, superseded, quest.id, 'FREQ=WEEKLY', addDays(day, -7));
	await seedSeries(sql, missed, quest.id, 'FREQ=WEEKLY', addDays(day, -3));

	await gotoLive(page, '/');
	await expect(row(page.getByTestId('today-list'), superseded)).toHaveCount(1);
	// Other overdue tasks (the seed's) may fold ours behind "Show N more".
	const more = page.getByTestId('overdue').getByRole('button', { name: /^Show \d+ more$/ });
	if ((await more.count()) > 0) await more.click();
	await expect(page.getByTestId('overdue').locator('li', { hasText: missed })).toHaveCount(1);
	await expect(page.getByTestId('overdue').locator('li', { hasText: superseded })).toHaveCount(0);
	await expect(row(page.getByTestId('today-list'), missed)).toHaveCount(0);
	expect(await occurrences(sql, superseded)).toEqual([addDays(day, -7), day]);
	expect(await occurrences(sql, missed)).toEqual([addDays(day, -3)]);
});
