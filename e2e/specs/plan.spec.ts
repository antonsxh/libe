/**
 * M3 — Plan the week: week navigation, query state surviving mutations, Other zones, drag &
 * drop (days, within a day, backlog) without ever changing a task's kind, backlog rail menu,
 * board scroll position.
 */
import type { Locator, Page } from '@playwright/test';
import {
	test,
	expect,
	gotoLive,
	actionDone,
	reloadLive,
	discardTimer,
	timerCmd
} from '../support/fixtures.ts';
import { addDays, createQuest, createTask, mondayOf, today, uid, type Sql } from '../support/db.ts';

const column = (page: Page, day: string) => page.locator(`.col[data-day="${day}"]`);
const questCards = (col: Locator) => col.locator('.group > ul.cards li.task .title');
const card = (scope: Locator | Page, title: string) => scope.locator('li.task', { hasText: title });
const rail = (page: Page) => page.getByRole('region', { name: 'Backlog' });
const params = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);

async function task(sql: Sql, id: string) {
	const [row] = await sql`select day, kind, quest_id, sort_order from tasks where id = ${id}`;
	return row;
}

/** Titles of a day's quest list, in the server's list order. */
async function dayOrder(sql: Sql, day: string, kind: 'quest' | 'other', like: string) {
	const rows = await sql`
		select title from tasks where day = ${day} and kind = ${kind} and title like ${`%${like}`}
		order by sort_order, created_at`;
	return rows.map((r) => r.title);
}

/** Next week: the board starts at the left there, so Mon–Wed are on screen. */
async function nextMonday(sql: Sql): Promise<string> {
	return addDays(mondayOf(await today(sql)), 7);
}

test('week navigation: ‹ › and Today; ?week= takes any day of a week', async ({ page, sql }) => {
	const monday = mondayOf(await today(sql));
	// A task in every visited week: a week without any shows its empty state, not columns.
	for (const day of [addDays(monday, -7), addDays(monday, 7), '2026-12-29'])
		await createTask(sql, { title: `Week nav ${uid()}`, day });
	const days = async () =>
		page
			.locator('.col[data-day]')
			.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.day));

	await gotoLive(page, '/plan');
	expect(await days()).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i)));
	await expect(page.getByRole('link', { name: 'Today' })).toHaveAttribute('aria-current', 'date');

	// Each click is a client-side navigation: wait for its URL and poll the rendered columns.
	const firstDay = async () => (await days())[0];
	await page.getByRole('link', { name: 'Next week' }).click();
	await expect(page).toHaveURL(new RegExp(`week=${addDays(monday, 7)}`));
	await expect.poll(firstDay).toBe(addDays(monday, 7));
	await expect(page.getByRole('link', { name: 'Today' })).not.toHaveAttribute(
		'aria-current',
		'date'
	);
	await page.getByRole('link', { name: 'Previous week' }).click();
	await expect(page).toHaveURL(new RegExp(`week=${monday}`));
	await page.getByRole('link', { name: 'Previous week' }).click();
	await expect(page).toHaveURL(new RegExp(`week=${addDays(monday, -7)}`));
	await expect.poll(firstDay).toBe(addDays(monday, -7));
	await page.getByRole('link', { name: 'Today' }).click();
	await expect(page).toHaveURL(/\/plan\??$/);
	await expect.poll(firstDay).toBe(monday);

	// A Thursday shows its week; garbage falls back to the current week.
	await gotoLive(page, '/plan?week=2026-12-31');
	expect(await days()).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => addDays('2026-12-28', i)));
	await expect(page.locator('.week-nav .range')).toHaveText('Dec 28 – Jan 3');
	await gotoLive(page, '/plan?week=not-a-day');
	expect((await days())[0]).toBe(monday);
});

test('?week, ?q, ?hideDone and ?other survive adds and ⋯ moves', async ({ page, sql }) => {
	const id = uid();
	const monday = await nextMonday(sql);
	const tue = addDays(monday, 1);
	const qa = await createQuest(sql, { name: `Keep A ${id}` });
	const qb = await createQuest(sql, { name: `Keep B ${id}` });
	const a = await createTask(sql, { title: `A work ${id}`, questId: qa.id, day: tue });
	await createTask(sql, { title: `B work ${id}`, questId: qb.id, day: tue });
	await createTask(sql, { title: `Other open ${id}`, day: tue });
	await createTask(sql, { title: `Other done ${id}`, day: tue, done: true });

	const query = { week: monday, q: qa.id, hideDone: '1', other: tue };
	await gotoLive(page, `/plan?${new URLSearchParams(query)}`);
	const col = column(page, tue);
	const check = async () => {
		expect(params(page)).toEqual(query);
		await expect(card(col, `A work ${id}`)).toBeVisible();
		await expect(card(col, `B work ${id}`)).toHaveCount(0);
		await expect(card(col, `Other open ${id}`)).toBeVisible();
		await expect(card(col, `Other done ${id}`)).toHaveCount(0);
	};
	await check();

	const add = col.locator('form.add').first();
	await add.getByPlaceholder('Add a task…').fill(`Added ${id}`);
	let done = actionDone(page, 'add');
	await add.getByRole('button', { name: 'Add', exact: true }).click();
	await done;
	await expect(card(col, `Added ${id}`)).toBeVisible();
	await check();
	expect((await sql`select quest_id, day from tasks where title = ${`Added ${id}`}`)[0]).toEqual({
		quest_id: qa.id,
		day: tue
	});

	await card(col, a.title)
		.getByRole('button', { name: `Actions for ${a.title}` })
		.click();
	done = actionDone(page, 'nextDay');
	await page.getByRole('menuitem', { name: 'Move to next day' }).click();
	await done;
	expect((await task(sql, a.id)).day).toBe(addDays(tue, 1));
	await expect(card(column(page, addDays(tue, 1)), a.title)).toBeVisible();
	expect(params(page)).toEqual(query);
});

test('"Hide done tasks" in the filter menu hides finished rows on the board and in the backlog', async ({
	page,
	sql
}) => {
	const id = uid();
	const monday = await nextMonday(sql);
	const tue = addDays(monday, 1);
	const quest = await createQuest(sql, { name: `Hide ${id}` });
	await createTask(sql, { title: `Open ${id}`, questId: quest.id, day: tue });
	await createTask(sql, { title: `Finished ${id}`, questId: quest.id, day: tue, done: true });
	await createTask(sql, { title: `Backlog done ${id}`, questId: quest.id, done: true });

	await gotoLive(page, `/plan?week=${monday}`);
	const col = column(page, tue);
	await expect(card(col, `Finished ${id}`)).toBeVisible();
	await expect(rail(page)).toContainText(`Backlog done ${id}`);

	await page.getByRole('button', { name: 'Filter tasks by quest' }).click();
	const menu = page.getByRole('dialog', { name: 'Quest filter' });
	const hide = menu.getByRole('switch', { name: 'Hide done tasks' });
	await expect(hide).not.toBeChecked();
	await hide.click();
	await expect(page).toHaveURL(/hideDone=1/);
	await expect(card(col, `Finished ${id}`)).toHaveCount(0);
	await expect(card(col, `Open ${id}`)).toBeVisible();
	await expect(rail(page)).not.toContainText(`Backlog done ${id}`);
	expect(params(page)).toMatchObject({ week: monday, hideDone: '1' });

	await reloadLive(page);
	await expect(card(column(page, tue), `Finished ${id}`)).toHaveCount(0);
	await page.getByRole('button', { name: 'Filter tasks by quest' }).click();
	await expect(menu.getByRole('switch', { name: 'Hide done tasks' })).toBeChecked();
	await menu.getByRole('switch', { name: 'Hide done tasks' }).click();
	await expect(page).not.toHaveURL(/hideDone/);
	await expect(card(column(page, tue), `Finished ${id}`)).toBeVisible();
});

test('"Other" from the picker creates an other task in the day\'s Other zone; its state is in the URL', async ({
	page,
	sql
}) => {
	const id = uid();
	const monday = await nextMonday(sql);
	const wed = addDays(monday, 2);
	await createTask(sql, { title: `Not empty ${id}`, day: monday }); // shows the week's columns
	await gotoLive(page, `/plan?week=${monday}`);
	const col = column(page, wed);

	// The day's one add row (last in its list): the picker unfolds once it holds a title.
	const add = col.locator('form.add').first();
	await add.getByPlaceholder('Add a task…').fill(`Errand ${id}`);
	await add.getByRole('button', { name: /^Quest: / }).click();
	await page.getByRole('menuitemradio', { name: 'Other', exact: true }).click();
	const done = actionDone(page, 'add');
	await add.getByPlaceholder('Add a task…').press('Enter');
	await done;
	expect(
		(await sql`select kind, quest_id, day from tasks where title = ${`Errand ${id}`}`)[0]
	).toEqual({
		kind: 'other',
		quest_id: null,
		day: wed
	});

	const toggle = col.getByRole('button', { name: /^Other\s*\d+$/ });
	await expect(toggle).toHaveAttribute('aria-expanded', 'false');
	await expect(questCards(col)).not.toContainText([`Errand ${id}`]);
	await toggle.click();
	await expect(page).toHaveURL(new RegExp(`other=${wed}`));
	await expect(card(col.locator('.other'), `Errand ${id}`)).toBeVisible();
	await reloadLive(page);
	await expect(card(col.locator('.other'), `Errand ${id}`)).toBeVisible();
	await col.getByRole('button', { name: /^Other\s*\d+$/ }).click();
	await expect(page).not.toHaveURL(/other=/);
	await expect(card(col, `Errand ${id}`)).toBeHidden();
});

test('a day\'s add row opens from its "+"; the quest circle then takes its place', async ({
	page,
	sql
}) => {
	const id = uid();
	const monday = await nextMonday(sql);
	const quest = await createQuest(sql, { name: `Circle ${id}` });
	await createTask(sql, { title: `Not empty ${id}`, day: monday });
	await gotoLive(page, `/plan?week=${monday}`);
	const add = column(page, addDays(monday, 1)).locator('form.add').first();
	const title = add.getByPlaceholder('Add a task…');
	const picker = add.getByRole('button', { name: /^Quest: / });
	await expect(picker).toBeHidden();

	// The round "+" (not only the text) opens the row; the quest circle replaces it.
	await add.locator('.plus').click();
	await expect(title).toBeFocused();
	await expect(add.locator('.plus')).toBeHidden();
	await expect(picker).toBeVisible();

	await title.fill(`Circled ${id}`);
	await picker.click();
	await page.getByRole('menuitemradio', { name: quest.name, exact: true }).click();
	await expect(picker).toHaveAccessibleName(`Quest: ${quest.name} (change)`);
	const done = actionDone(page, 'add');
	await add.getByRole('button', { name: 'Add', exact: true }).click();
	await done;
	expect(await sql`select kind, quest_id, day from tasks where title = ${`Circled ${id}`}`).toEqual(
		[{ kind: 'quest', quest_id: quest.id, day: addDays(monday, 1) }]
	);
	await reloadLive(page);
	await expect(card(column(page, addDays(monday, 1)), `Circled ${id}`)).toBeVisible();
});

test('drag & drop moves cards across days and within a day, before the card under the pointer', async ({
	page,
	sql
}) => {
	const id = uid();
	const monday = await nextMonday(sql);
	const tue = addDays(monday, 1);
	const quest = await createQuest(sql, { name: `Drag ${id}` });
	const m1 = await createTask(sql, { title: `M1 ${id}`, questId: quest.id, day: monday });
	const t1 = await createTask(sql, { title: `T1 ${id}`, questId: quest.id, day: tue });
	const t2 = await createTask(sql, { title: `T2 ${id}`, questId: quest.id, day: tue });
	await gotoLive(page, `/plan?week=${monday}&q=${quest.id}`);

	// Upper half of T2 → M1 goes in front of T2.
	let done = actionDone(page, 'moveTo');
	await card(page, m1.title).dragTo(card(column(page, tue), t2.title), {
		targetPosition: { x: 20, y: 4 }
	});
	await done;
	expect(await dayOrder(sql, tue, 'quest', id)).toEqual([t1.title, m1.title, t2.title]);
	await expect(questCards(column(page, tue))).toHaveText([t1.title, m1.title, t2.title]);
	await expect(questCards(column(page, monday))).toHaveCount(0);

	// Within the day: T2 onto the upper half of T1 → first.
	done = actionDone(page, 'moveTo');
	await card(page, t2.title).dragTo(card(column(page, tue), t1.title), {
		targetPosition: { x: 20, y: 4 }
	});
	await done;
	expect(await dayOrder(sql, tue, 'quest', id)).toEqual([t2.title, t1.title, m1.title]);

	// Empty space below the cards = end of the list.
	done = actionDone(page, 'moveTo');
	await card(page, t2.title).dragTo(column(page, tue), {
		targetPosition: { x: 40, y: (await column(page, tue).boundingBox())!.height - 10 }
	});
	await done;
	await reloadLive(page);
	await expect(questCards(column(page, tue))).toHaveText([t1.title, m1.title, t2.title]);
});

test('drag & drop to and from the backlog; a task never changes its kind', async ({
	page,
	sql
}) => {
	const id = uid();
	const monday = await nextMonday(sql);
	const wed = addDays(monday, 2);
	const quest = await createQuest(sql, { name: `Kind ${id}` });
	const qt = await createTask(sql, { title: `Quest task ${id}`, questId: quest.id, day: monday });
	const ot = await createTask(sql, { title: `Other task ${id}`, day: monday });
	const bl = await createTask(sql, { title: `Backlog task ${id}`, questId: quest.id });
	await createTask(sql, { title: `Wed quest ${id}`, questId: quest.id, day: wed });
	await gotoLive(page, `/plan?week=${monday}&other=${monday}`);

	// An other task dropped onto Wednesday's quest cards lands in Wednesday's Other list.
	let done = actionDone(page, 'moveTo');
	await card(page, ot.title).dragTo(card(column(page, wed), `Wed quest ${id}`));
	await done;
	expect(await task(sql, ot.id)).toMatchObject({ day: wed, kind: 'other', quest_id: null });
	const [{ n }] =
		await sql`select count(*)::int as n from tasks where day = ${wed} and kind = 'other'`;
	await column(page, wed)
		.getByRole('button', { name: `Other ${n}` })
		.click();
	await expect(card(column(page, wed).locator('.other'), ot.title)).toBeVisible();
	await expect(questCards(column(page, wed)).filter({ hasText: id })).toHaveText([
		`Wed quest ${id}`
	]);

	// Day → backlog rail: the quest task joins its quest's backlog group (scrolled into the
	// rail's view first — other runs' groups and the Overdue group may push it below).
	await rail(page).locator('.group', { hasText: quest.name }).scrollIntoViewIfNeeded();
	done = actionDone(page, 'moveTo');
	const railBox = (await rail(page).boundingBox())!;
	await card(page, qt.title).dragTo(rail(page), {
		targetPosition: { x: railBox.width / 2, y: railBox.height - 10 }
	});
	await done;
	expect(await task(sql, qt.id)).toMatchObject({ day: null, kind: 'quest', quest_id: quest.id });
	const group = rail(page).locator('.group', { hasText: quest.name });
	await expect(group.locator('.rtitle')).toContainText([bl.title, qt.title]);

	// Backlog → a day column.
	done = actionDone(page, 'moveTo');
	// Below every card of the day (other runs may have filled it) = end of its quest list.
	const wedBox = (await column(page, wed).boundingBox())!;
	await rail(page)
		.locator('li.row', { hasText: bl.title })
		.dragTo(column(page, wed), { targetPosition: { x: wedBox.width / 2, y: wedBox.height - 10 } });
	await done;
	expect(await task(sql, bl.id)).toMatchObject({ day: wed, kind: 'quest' });
	await expect(questCards(column(page, wed)).filter({ hasText: id })).toHaveText([
		`Wed quest ${id}`,
		bl.title
	]);
});

test('backlog rail ⋯ Move to today and Delete', async ({ page, sql }) => {
	const id = uid();
	const day = await today(sql);
	const quest = await createQuest(sql, { name: `Rail ${id}` });
	const move = await createTask(sql, { title: `Rail move ${id}`, questId: quest.id });
	const del = await createTask(sql, { title: `Rail other ${id}` });
	await gotoLive(page, '/plan');

	const row = (title: string) => rail(page).locator('li.row', { hasText: title });
	await row(move.title)
		.getByRole('button', { name: `Actions for ${move.title}` })
		.click();
	let done = actionDone(page, 'moveTo');
	await page.getByRole('menuitem', { name: 'Move to today' }).click();
	await done;
	expect((await task(sql, move.id)).day).toBe(day);
	await expect(card(column(page, day), move.title)).toBeVisible();

	// "Other" tasks without a day have their own backlog group — folded after its first rows
	// once other tests have filled it.
	const other = rail(page).locator('.group', { hasText: 'Other' });
	const more = other.getByRole('button', { name: /^Show \d+ more$/ });
	if (await more.isVisible()) await more.click();
	await expect(other.locator('.rtitle')).toContainText([del.title]);
	await row(del.title)
		.getByRole('button', { name: `Actions for ${del.title}` })
		.click();
	done = actionDone(page, 'deleteTask');
	await page.getByRole('menuitem', { name: 'Delete' }).click();
	await done;
	await expect(row(del.title)).toHaveCount(0);
	expect(await sql`select 1 from tasks where id = ${del.id}`).toHaveLength(0);
});

test('a backlog task checked off (or its timer completed) moves to today, and stays there', async ({
	page,
	sql,
	api
}) => {
	const id = uid();
	const day = await today(sql);
	const quest = await createQuest(sql, { name: `Done here ${id}` });
	const checked = await createTask(sql, { title: `Checked ${id}`, questId: quest.id });
	const timed = await createTask(sql, { title: `Timed ${id}` }); // Other, in the backlog
	await discardTimer(api);
	await gotoLive(page, '/plan');

	// The rail's check: the row leaves the backlog and is done in today's column.
	const done = actionDone(page, 'toggle');
	await rail(page)
		.locator('li.row', { hasText: checked.title })
		.getByRole('button', { name: 'Mark as done' })
		.click();
	await expect(rail(page)).not.toContainText(checked.title);
	await expect(card(column(page, day), checked.title)).toHaveClass(/done/);
	await done;
	expect(await task(sql, checked.id)).toMatchObject({ day, quest_id: quest.id });

	// Completing a timer does the same.
	await timerCmd(api, { action: 'start', taskId: timed.id, mode: 'focus' });
	expect((await timerCmd(api, { action: 'complete' })).status).toBe(200);
	expect(await task(sql, timed.id)).toMatchObject({ day, kind: 'other' });

	await reloadLive(page);
	await expect(rail(page)).not.toContainText(checked.title);
	await expect(rail(page)).not.toContainText(timed.title);

	// Unchecking keeps it on today, open.
	const undone = actionDone(page, 'toggle');
	await card(column(page, day), checked.title)
		.getByRole('button', { name: 'Mark as not done' })
		.click();
	await undone;
	await reloadLive(page);
	await expect(card(column(page, day), checked.title)).not.toHaveClass(/done/);
	await expect(rail(page)).not.toContainText(checked.title);
	expect((await sql`select day, done_at from tasks where id = ${checked.id}`)[0]).toEqual({
		day,
		done_at: null
	});
});

test.describe('narrow board', () => {
	// Narrow enough that the week overflows on any weekday (past days fold into strips).
	test.use({ viewport: { width: 760, height: 900 } });

	test("today is scrolled into view once; mutations don't move the board", async ({
		page,
		sql
	}) => {
		const day = await today(sql);
		await gotoLive(page, '/plan');
		const board = page.locator('.board');
		const inView = async () => {
			const b = (await board.boundingBox())!;
			const c = (await column(page, day).boundingBox())!;
			return c.x >= b.x - 1 && c.x + c.width <= b.x + b.width + 1;
		};
		await expect.poll(inView).toBe(true);

		// Scroll away from where the page put the board, then mutate the page.
		const max = await board.evaluate((el) => el.scrollWidth - el.clientWidth);
		expect(max).toBeGreaterThan(0);
		const opened = await board.evaluate((el) => el.scrollLeft);
		const target = opened === 0 ? max : 0;
		await board.evaluate((el, x) => (el.scrollLeft = x), target);

		// Submit without focusing anything on the board (focus would scroll it by itself).
		const done = actionDone(page, 'addBacklog');
		await rail(page)
			.locator('form.add')
			.evaluate((form: HTMLFormElement, title) => {
				(form.elements.namedItem('title') as HTMLInputElement).value = title;
				form.requestSubmit();
			}, `Scroll ${uid()}`);
		await done;
		expect(await board.evaluate((el) => el.scrollLeft)).toBe(target);
	});
});

test('the current week fits at 1600px: today … Sunday without scrolling sideways', async ({
	page,
	sql
}) => {
	const sunday = addDays(mondayOf(await today(sql)), 6);
	await createTask(sql, { title: `Sunday ${uid()}`, day: sunday }); // the week shows its columns
	await gotoLive(page, '/plan');
	const board = page.locator('.board');
	expect(await board.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
	const b = (await board.boundingBox())!;
	const c = (await column(page, sunday).boundingBox())!;
	expect(c.x).toBeGreaterThanOrEqual(b.x);
	expect(c.x + c.width).toBeLessThanOrEqual(b.x + b.width + 1);
	expect(c.x + c.width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test("the current week's past days fold: a folded day takes drops and unfolds to its tasks", async ({
	page,
	sql
}) => {
	const id = uid();
	const day = await today(sql);
	test.skip(day === mondayOf(day), 'on a Monday the current week has no past day');
	const yesterday = addDays(day, -1);
	const quest = await createQuest(sql, { name: `Fold ${id}` });
	const past = await createTask(sql, { title: `Past ${id}`, questId: quest.id, day: yesterday });
	const move = await createTask(sql, { title: `Move ${id}`, questId: quest.id, day });

	await gotoLive(page, '/plan');
	const col = column(page, yesterday);
	const unfold = col.getByRole('button', { name: /^Show .* open$/ });
	await expect(unfold).toBeVisible();
	await expect(card(col, past.title)).toBeHidden();

	// Drop today's task on the folded day: it moves there (the end of its list).
	const done = actionDone(page, 'moveTo');
	await card(column(page, day), move.title).dragTo(unfold);
	await done;
	expect((await task(sql, move.id)).day).toBe(yesterday);
	await expect(card(col, move.title)).toBeHidden(); // still folded

	// Unfolding shows the day's tasks; "Collapse" folds it again.
	await unfold.click();
	await expect(card(col, past.title)).toBeVisible();
	await expect(questCards(col)).toContainText([past.title, move.title]);
	await col.getByRole('button', { name: /^Collapse / }).click();
	await expect(card(col, past.title)).toBeHidden();
	await expect(unfold).toBeVisible();
});

test('a week with nothing planned shows "Nothing planned"; "Add a task" opens the week at its add row', async ({
	page,
	sql
}) => {
	const id = uid();
	// A far future week without any task (other tests only use the next few weeks).
	let monday = '';
	for (let attempt = 0; attempt < 50 && !monday; attempt++) {
		const candidate = addDays(
			mondayOf(await today(sql)),
			7 * (60 + Math.floor(Math.random() * 400))
		);
		const [{ n }] =
			await sql`select count(*)::int as n from tasks where day between ${candidate} and ${addDays(candidate, 6)}`;
		if (n === 0) monday = candidate;
	}
	expect(monday).not.toBe('');
	await gotoLive(page, `/plan?week=${monday}`);

	const empty = page.getByTestId('plan-empty');
	await expect(empty).toContainText('Nothing planned');
	await expect(page.locator('.col[data-day]')).toHaveCount(0);
	await expect(rail(page)).toBeVisible(); // the backlog stays
	await expect(page.getByRole('link', { name: 'Next week' })).toBeVisible();

	// Another week: its Monday's add row gets the focus.
	await empty.getByRole('button', { name: 'Add a task' }).click();
	const input = column(page, monday).locator('form.add input[name=title]');
	await expect(input).toBeFocused();
	await input.fill(`First of the week ${id}`);
	const done = actionDone(page, 'add');
	await input.press('Enter');
	await done;
	expect((await sql`select day from tasks where title = ${`First of the week ${id}`}`)[0].day).toBe(
		monday
	);
	await reloadLive(page);
	await expect(page.getByTestId('plan-empty')).toHaveCount(0);
	await expect(card(column(page, monday), `First of the week ${id}`)).toBeVisible();
});

test('a long backlog group shows its first rows; "Show N more" unfolds it, a fresh page folds it again', async ({
	page,
	sql
}) => {
	const id = uid();
	const quest = await createQuest(sql, { name: `Fold ${id}` });
	for (let i = 1; i <= 10; i++)
		await createTask(sql, { title: `Fold ${id} ${String(i).padStart(2, '0')}`, questId: quest.id });
	await gotoLive(page, '/plan');

	const group = rail(page).locator('.group', { hasText: quest.name });
	const rows = group.locator('li.row .rtitle');
	await expect(rows).toHaveCount(8);
	await expect(rows.first()).toHaveText(`Fold ${id} 01`);
	await expect(group.locator('.count')).toHaveText('10');

	await group.getByRole('button', { name: 'Show 2 more' }).click();
	await expect(rows).toHaveCount(10);
	await expect(rows.last()).toHaveText(`Fold ${id} 10`);
	await group.getByRole('button', { name: 'Show less' }).click();
	await expect(rows).toHaveCount(8);

	// Checking off a folded-away row works once shown, and the server has it.
	await group.getByRole('button', { name: 'Show 2 more' }).click();
	const last = group.locator('li.row', { hasText: `Fold ${id} 10` });
	const done = actionDone(page, 'toggle');
	await last.getByRole('button', { name: 'Mark as done' }).click();
	await done;
	expect(
		await sql`select done_at is not null as done from tasks where title = ${`Fold ${id} 10`}`
	).toEqual([{ done: true }]);

	await reloadLive(page);
	await expect(rows).toHaveCount(8);
});

test('with a backlog taller than the rail, its add row still takes a quest and adds', async ({
	page,
	sql
}) => {
	const id = uid();
	const quests = [];
	for (let q = 0; q < 4; q++) {
		const quest = await createQuest(sql, { name: `Tall ${id} ${q}` });
		quests.push(quest);
		for (let i = 0; i < 9; i++)
			await createTask(sql, { title: `Tall ${id} ${q}/${i}`, questId: quest.id });
	}
	await gotoLive(page, '/plan');

	const form = rail(page).locator('form.add[data-intent=addBacklog]');
	await form.getByPlaceholder('Add to backlog…').fill(`Tall ${id} added`);
	await form.getByRole('button', { name: /^Quest: / }).click();
	await page.getByRole('menuitemradio', { name: quests[2].name }).click();
	const done = actionDone(page, 'addBacklog');
	await form.getByRole('button', { name: 'Add', exact: true }).click();
	await done;

	expect(await sql`select quest_id, day from tasks where title = ${`Tall ${id} added`}`).toEqual([
		{ quest_id: quests[2].id, day: null }
	]);
	await expect(
		rail(page)
			.locator('.group', { hasText: quests[2].name })
			.locator('li.row', {
				hasText: `Tall ${id} added`
			})
	).toBeVisible();
});
