/**
 * Planning gaps (#61): time blocks on any day (Plan's row ⋯ → Calendar: move, resize, delete),
 * subscribed calendar events in Home's daily plan, and "Add task" in the command palette.
 */
import type { Locator, Page } from '@playwright/test';
import { test, expect, actionDone, gotoLive } from '../support/fixtures.ts';
import { addDays, createQuest, createSession, createTask, today, uid } from '../support/db.ts';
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
					`DTSTART;TZID=Europe/Berlin:${icsDay(day)}T100000`,
					`DTEND;TZID=Europe/Berlin:${icsDay(day)}T113000`,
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
	// Let running animations settle before measuring.
	await page.evaluate(() =>
		Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))
	);
	const box = (await block.boundingBox())!;
	await page.mouse.click(box.x + box.width - 12, box.y + box.height / 2);
}
