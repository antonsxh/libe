/**
 * Planning gaps (#61): time blocks on any day (Plan's row ⋯ → Calendar: move, resize, delete),
 * subscribed calendar events in Home's daily plan, and "Add task" in the command palette.
 * Follow-ups (#72): dragging planned blocks in the Calendar grid and "Log as planned".
 */
import { TIME_ZONE } from '../support/env.ts';
import type { Locator, Page } from '@playwright/test';
import { test, expect, actionDone, gotoLive, reloadLive } from '../support/fixtures.ts';
import {
	addDays,
	createQuest,
	createSession,
	createTask,
	emptyPastWeek,
	today,
	uid,
	type Sql
} from '../support/db.ts';
import { settle, touch, touchDrag } from '../support/touch.ts';
import { FakeCalendarHost, ics, icsDay } from '../support/fake-ics.ts';

test('a task is time-blocked on its own day from Plan, then moved and deleted in the Calendar', async ({
	page,
	sql
}) => {
	const id = uid();
	const tomorrow = addDays(await today(sql), 1);
	const quest = await createQuest(sql, { name: `Block ${id}` });
	const task = await createTask(sql, {
		title: `Tomorrow ${id}`,
		questId: quest.id,
		day: tomorrow,
		durationMin: 45
	});
	const blocks = () => sql`select day, start_min, end_min from blocks where task_id = ${task.id}`;

	await gotoLive(page, `/plan?week=${tomorrow}`);
	await page
		.locator(`[data-day="${tomorrow}"]`)
		.getByRole('button', { name: `Actions for ${task.title}` })
		.click();
	await page.getByRole('menuitem', { name: 'Time-block…' }).click();
	const dialog = page.getByRole('dialog', { name: 'Time-block' });
	await expect(dialog.getByLabel('Day')).toHaveValue(tomorrow);
	await expect(dialog.getByLabel('Duration (minutes)')).toHaveValue('45');
	await dialog.getByLabel('Start').fill('14:00');
	let done = actionDone(page, 'block');
	await dialog.getByRole('button', { name: 'Add block' }).click();
	await done;
	await expect(dialog).toBeHidden();
	expect(await blocks()).toEqual([{ day: tomorrow, start_min: 840, end_min: 885 }]);

	// Calendar "Show plan": edit time, length and day; then delete.
	await gotoLive(page, `/calendar?week=${tomorrow}&plan=1`);
	const block = page.locator(`[data-planned-block]`).filter({ hasText: task.title });
	await block.click();
	const edit = page.getByRole('dialog', { name: 'Edit time block' });
	const target = addDays(tomorrow, 1);
	await edit.getByLabel('Day').fill(target);
	await edit.getByLabel('Start').fill('09:30');
	await edit.getByLabel('Duration (minutes)').fill('60');
	done = actionDone(page, 'blockUpdate');
	await edit.getByRole('button', { name: 'Save' }).click();
	await done;
	await expect(edit).toBeHidden();
	expect(await blocks()).toEqual([{ day: target, start_min: 570, end_min: 630 }]);

	await gotoLive(page, `/calendar?week=${target}&plan=1`);
	await page.locator(`[data-planned-block]`).filter({ hasText: task.title }).click();
	done = actionDone(page, 'blockDelete');
	await page
		.getByRole('dialog', { name: 'Edit time block' })
		.getByRole('button', { name: 'Delete' })
		.click();
	await done;
	expect(await blocks()).toHaveLength(0);
});

test.describe('subscribed calendar events on Home', () => {
	const host = new FakeCalendarHost();
	test.beforeAll(() => host.start());
	test.afterAll(() => host.stop());
	test.afterEach(async ({ sql }) => {
		await sql`delete from calendar_feeds`;
	});

	test("today's events show read-only in the daily plan, all-day ones as chips", async ({
		page,
		sql
	}) => {
		const id = uid();
		const day = await today(sql);
		const [meeting, holiday] = [`Dentist ${id}`, `Holiday ${id}`];
		const url = host.feed(
			ics(
				`Feed ${id}`,
				[
					`UID:meet-${id}`,
					`DTSTART;TZID=${TIME_ZONE}:${icsDay(day)}T100000`,
					`DTEND;TZID=${TIME_ZONE}:${icsDay(day)}T113000`,
					`SUMMARY:${meeting}`
				],
				[`UID:hol-${id}`, `DTSTART;VALUE=DATE:${icsDay(day)}`, `SUMMARY:${holiday}`]
			)
		);
		await sql`insert into calendar_feeds (name, url, color) values (${`Feed ${id}`}, ${url}, 'teal')`;

		await gotoLive(page, '/');
		const plan = page.getByRole('region', { name: 'Daily plan' });
		await plan.getByRole('button', { name: 'Whole day' }).click();
		const event = plan.locator('[data-feed-event]').filter({ hasText: meeting });
		await expect(event).toBeVisible();
		expect(await event.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--s'))).toBe(
			'600'
		);
		// Not editable: no block dialog.
		await event.click({ force: true });
		await expect(page.getByRole('dialog', { name: 'Edit time block' })).toHaveCount(0);
		await expect(plan.locator('.allday').filter({ hasText: holiday })).toBeVisible();
	});
});

test('the palette adds a task to today or the backlog, with an optional @quest', async ({
	page,
	sql
}) => {
	const id = uid();
	const day = await today(sql);
	const quest = await createQuest(sql, { name: `Capture ${id}` });
	const row = async (title: string) =>
		(await sql`select kind, quest_id, day from tasks where title = ${title}`)[0];

	await gotoLive(page, '/plan');
	const add = async (text: string, option: RegExp) => {
		await page.keyboard.press('ControlOrMeta+k');
		await page.getByRole('combobox', { name: /Search pages/ }).fill(text);
		await page.getByRole('option', { name: option }).click();
		await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeHidden();
	};

	const plain = `Plain ${id}`;
	await add(plain, /Add task.*To today/);
	await expect.poll(() => row(plain)).toMatchObject({ kind: 'other', quest_id: null, day });

	const quested = `Quested ${id}`;
	await add(`${quested} @capture ${id}`, /Add task.*backlog/);
	await expect
		.poll(() => row(quested))
		.toMatchObject({ kind: 'quest', quest_id: quest.id, day: null });
});

test('Enter before the search has answered opens nothing new: no task is created by accident', async ({
	page,
	sql
}) => {
	const title = `Existing ${uid()}`;
	await createTask(sql, { title, day: await today(sql) });
	const count = async () =>
		(await sql`select count(*)::int n from tasks where title = ${title}`)[0].n;
	let release = () => {};
	const held = new Promise<void>((resolve) => (release = resolve));
	await page.route('**/api/search**', async (route) => {
		await held;
		await route.continue();
	});

	await gotoLive(page, '/plan');
	await page.keyboard.press('ControlOrMeta+k');
	const input = page.getByRole('combobox', { name: /Search pages/ });
	await input.fill(title);
	await page.keyboard.press('Enter');
	release();
	const found = page
		.getByRole('option', { name: new RegExp(title) })
		.filter({ hasNotText: 'Add task' });
	await expect(found).toHaveAttribute('aria-selected', 'true');
	expect(await count()).toBe(1);
});

test('a task the palette cannot add keeps the text and says why', async ({
	page,
	sql,
	console: guard
}) => {
	guard.allow(/status of 400/);
	const text = `Long ${uid()} ${'x'.repeat(220)}`;
	await gotoLive(page, '/plan');
	await page.keyboard.press('ControlOrMeta+k');
	const palette = page.getByRole('dialog', { name: 'Command palette' });
	const input = palette.getByRole('combobox', { name: /Search pages/ });
	await input.fill(text);
	await palette.getByRole('option', { name: /Add task.*To today/ }).click();
	await expect(palette.getByRole('alert')).toContainText('at most 200 characters');
	await expect(input).toHaveValue(text);
	expect(await sql`select 1 from tasks where title = ${text}`).toHaveLength(0);
	// Shortened, it goes through.
	await input.fill(text.slice(0, 40));
	await expect(palette.getByRole('alert')).toHaveCount(0);
	await palette.getByRole('option', { name: /Add task.*To today/ }).click();
	await expect(palette).toBeHidden();
	await expect
		.poll(async () => (await sql`select 1 from tasks where title = ${text.slice(0, 40)}`).length)
		.toBe(1);
});

test('a planned block under a logged session can still be opened in the Calendar @mobile', async ({
	page,
	sql
}) => {
	const day = addDays(await today(sql), -1);
	const task = await createTask(sql, { title: `Covered ${uid()}`, day });
	await sql`insert into blocks (task_id, day, start_min, end_min) values (${task.id}, ${day}, 600, 660)`;
	await createSession(sql, { taskId: task.id, day, start: '10:00', minutes: 60 });

	await gotoLive(page, `/calendar?week=${day}&day=${day}&plan=1`);
	const block = page.locator(`[data-planned-block][aria-label*="${task.title}"]`);
	await clickStrip(page, block);
	await expect(page.getByRole('dialog', { name: 'Edit time block' })).toBeVisible();
});

/**
 * Click the strip a covering entry leaves free at a planned block's right edge — a real click
 * at those coordinates, so whatever lies on top gets it. (Playwright's `position` click
 * misjudges the hit target under iPhone emulation.) Not at the very edge: the touch press
 * feedback shrinks the block, and the release would then miss it.
 */
async function clickStrip(page: Page, block: Locator) {
	await block.evaluate((el) => el.scrollIntoView({ block: 'center' }));
	await settle(page);
	// A refresh may still re-lay the day out (a new session narrows the block to a strip): click
	// only once the block stopped moving, or the click lands where it was.
	let box = (await block.boundingBox())!;
	await expect
		.poll(async () => {
			const prev = box;
			await page.evaluate(
				() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
			);
			box = (await block.boundingBox())!;
			return JSON.stringify(prev) === JSON.stringify(box);
		})
		.toBe(true);
	await page.mouse.click(box.x + box.width - 12, box.y + box.height / 2);
}

/** A planned 10:00–11:00 block on `day`. */
async function plannedBlock(sql: Sql, day: string, start = 600, end = 660) {
	const task = await createTask(sql, { title: `Drag ${uid()}`, day });
	const [block] = await sql`insert into blocks (task_id, day, start_min, end_min)
		values (${task.id}, ${day}, ${start}, ${end}) returning id`;
	const stored = async () =>
		(await sql`select day, start_min, end_min from blocks where id = ${block.id}`)[0];
	return { task, id: block.id as string, stored };
}
const planned = (page: Page, id: string) => page.locator(`[data-planned-block="${id}"]`);
const preview = (page: Page) => page.locator('[data-drag-preview]');
/** One hour of the Calendar grid in px (`--cal-hour`). */
const HOUR = 50;

test('Calendar: a planned block is dragged to another day and time and resized; Escape cancels', async ({
	page,
	sql
}) => {
	const monday = await emptyPastWeek(sql);
	const tuesday = addDays(monday, 1);
	const { id, stored } = await plannedBlock(sql, monday);
	await gotoLive(page, `/calendar?week=${monday}&plan=1`);
	const block = planned(page, id);
	const dialog = page.getByRole('dialog', { name: 'Edit time block' });

	/** Press at the middle of the block (or its lower edge) and move by (dx, dy). */
	const grab = async (dx: number, dy: number, edge = false) => {
		await block.scrollIntoViewIfNeeded();
		const box = (await block.boundingBox())!;
		const x = box.x + box.width / 2;
		const y = edge ? box.y + box.height - 3 : box.y + box.height / 2;
		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(x + dx, y + dy, { steps: 8 });
	};
	const column = async (day: string) =>
		(await page.locator(`.cal .col[data-day="${day}"]`).boundingBox())!;
	const dayWidth = (await column(tuesday)).x - (await column(monday)).x;

	// Cancelled with Escape: nothing is saved, and letting go opens nothing.
	await grab(dayWidth, HOUR * 2);
	await expect(preview(page)).toContainText('12:00 – 13:00');
	await page.keyboard.press('Escape');
	await expect(preview(page)).toHaveCount(0);
	await page.mouse.up();
	await expect(dialog).toBeHidden();
	expect(await stored()).toEqual({ day: monday, start_min: 600, end_min: 660 });

	// Move: a day to the right, 1 h 40 min down → snapped to quarter hours.
	await grab(dayWidth, (HOUR * 100) / 60);
	let done = actionDone(page, 'blockUpdate');
	await page.mouse.up();
	await done;
	expect(await stored()).toEqual({ day: tuesday, start_min: 705, end_min: 765 });
	await expect(dialog).toBeHidden();
	await expect(preview(page)).toHaveCount(0);

	// Resize at the lower edge: half an hour longer, same start and day.
	await grab(0, HOUR / 2, true);
	done = actionDone(page, 'blockUpdate');
	await page.mouse.up();
	await done;
	expect(await stored()).toEqual({ day: tuesday, start_min: 705, end_min: 795 });

	// The week (and "Show plan") stays; a plain click still opens the dialog.
	await reloadLive(page);
	await expect(page).toHaveURL(new RegExp(`week=${monday}&plan=1`));
	await block.click();
	await expect(dialog.getByLabel('Start')).toHaveValue('11:45');
	await expect(dialog.getByLabel('Duration (minutes)')).toHaveValue('90');
});

test('Calendar by touch: a swipe or scroll leaves a planned block alone, press and hold moves it @mobile-only', async ({
	page,
	sql
}) => {
	const monday = await emptyPastWeek(sql);
	const { id, stored } = await plannedBlock(sql, monday, 600, 720);
	await gotoLive(page, `/calendar?week=${monday}&day=${monday}&plan=1`);
	const block = planned(page, id);
	const phone = page.viewportSize()!.width <= 720;

	/** The block in the middle of the grid, clear of the sticky day header (stops a fling). */
	const centre = async () => {
		await block.evaluate((el) => el.scrollIntoView({ block: 'center' }));
		await settle(page);
	};

	// Scrolling that starts on the block scrolls the grid (where it is taller than its box).
	const grid = page.locator('.cal');
	await centre();
	const [before, room] = await grid.evaluate((el) => [
		el.scrollTop,
		el.scrollHeight - el.clientHeight - el.scrollTop
	]);
	await touchDrag(page, block, 0, -150);
	if (room > 0)
		await expect.poll(() => grid.evaluate((el) => el.scrollTop)).toBeGreaterThan(before);
	await expect(preview(page)).toHaveCount(0);
	expect(await stored()).toEqual({ day: monday, start_min: 600, end_min: 720 });
	await reloadLive(page);

	// Press and hold, then move one hour down.
	await centre();
	let finger = await touch(page, block, { x: 20, y: 30 });
	await expect(preview(page)).toBeVisible();
	await finger.drag(0, HOUR);
	await expect(preview(page)).toContainText('11:00 – 13:00');
	let done = actionDone(page, 'blockUpdate');
	await finger.end();
	await done;
	expect(await stored()).toEqual({ day: monday, start_min: 660, end_min: 780 });

	// Held at the lower edge, it is resized.
	await centre();
	const height = (await block.boundingBox())!.height;
	finger = await touch(page, block, { x: 20, y: height - 5 });
	await expect(preview(page)).toBeVisible();
	await finger.drag(0, -HOUR / 2);
	done = actionDone(page, 'blockUpdate');
	await finger.end();
	await done;
	expect(await stored()).toEqual({ day: monday, start_min: 660, end_min: 750 });

	// A tap opens the dialog; on phones a sideways swipe on the block steps to the next day.
	await centre();
	await block.tap();
	const dialog = page.getByRole('dialog', { name: 'Edit time block' });
	await expect(dialog).toBeVisible();
	await dialog.getByRole('button', { name: 'Cancel' }).tap();
	await expect(dialog).toBeHidden();
	if (phone) {
		await touchDrag(page, block, -200, 0);
		await expect(page).toHaveURL(new RegExp(`day=${addDays(monday, 1)}`));
		expect(await stored()).toEqual({ day: monday, start_min: 660, end_min: 750 });
	}
});

test('"Log as planned" logs the block once; a future block offers nothing @mobile', async ({
	page,
	sql,
	api
}) => {
	const monday = await emptyPastWeek(sql);
	const past = await plannedBlock(sql, monday, 600, 645);
	const sessions = (taskId: string) => sql`
		select source, duration_min,
			to_char(started_at at time zone ${TIME_ZONE}, 'YYYY-MM-DD HH24:MI') as at
		from sessions where task_id = ${taskId}`;
	await gotoLive(page, `/calendar?week=${monday}&day=${monday}&plan=1`);
	const dialog = page.getByRole('dialog', { name: 'Edit time block' });
	const log = dialog.getByRole('button', { name: 'Log as planned' });
	// Once logged, the session covers the block but for a strip at its right edge.
	const open = () => clickStrip(page, planned(page, past.id));

	await open();
	await expect(dialog).toContainText('Logs 10:00 – 10:45.');
	// Unsaved changes: what would be logged is not what the fields say.
	await dialog.getByLabel('Duration (minutes)').fill('90');
	await expect(log).toBeDisabled();
	await dialog.getByLabel('Duration (minutes)').fill('45');
	await log.click();
	await expect(dialog).toBeHidden();
	expect(await sessions(past.task.id)).toEqual([
		{ source: 'manual', duration_min: 45, at: `${monday} 10:00` }
	]);
	await expect(page.locator('.cal .entry', { hasText: past.task.title })).toBeVisible();

	await open();
	await expect(dialog).toContainText('Time is already logged for this task here.');
	await expect(log).toHaveCount(0);
	expect((await api.post('/api/sessions', { data: { blockId: past.id } })).status()).toBe(409);

	// Two requests at once log a block once.
	const twice = await plannedBlock(sql, monday, 840, 900);
	const both = await Promise.all(
		[0, 1].map(() => api.post('/api/sessions', { data: { blockId: twice.id } }))
	);
	expect(both.map((r) => r.status()).sort()).toEqual([200, 409]);
	expect(await sessions(twice.task.id)).toHaveLength(1);

	const tomorrow = addDays(await today(sql), 1);
	const future = await plannedBlock(sql, tomorrow);
	expect((await api.post('/api/sessions', { data: { blockId: future.id } })).status()).toBe(400);
	await gotoLive(page, `/calendar?week=${tomorrow}&day=${tomorrow}&plan=1`);
	const asked = page.waitForResponse((r) => r.url().includes(`blockId=${future.id}`));
	await planned(page, future.id).click();
	await asked;
	await expect(dialog.getByLabel('Start')).toHaveValue('10:00');
	await expect(log).toHaveCount(0);
	expect(await sessions(future.task.id)).toHaveLength(0);
});

test('"Log as planned" on a block that is still running logs up to now', async ({ page, sql }) => {
	// Today 00:00–24:00 has always begun and never ended.
	const day = await today(sql);
	const running = await plannedBlock(sql, day, 0, 1440);
	await gotoLive(page, '/');
	const plan = page.getByRole('region', { name: 'Daily plan' });
	await plan
		.getByRole('button', { name: new RegExp(`Edit time block: ${running.task.title}`) })
		.click();
	const dialog = page.getByRole('dialog', { name: 'Edit time block' });
	await expect(dialog).toContainText(/Logs 00:00 – \d\d:\d\d, up to now\./);
	await dialog.getByRole('button', { name: 'Log as planned' }).click();
	await expect(dialog).toBeHidden();
	const [s] = await sql`
		select ended_at <= now() as past, ended_at > now() - interval '3 minutes' as recent
		from sessions where task_id = ${running.task.id}`;
	expect(s).toEqual({ past: true, recent: true });
	await sql`delete from tasks where id = ${running.task.id}`;
});
