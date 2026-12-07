/**
 * Menus and the quest picker on touch screens (iPhone / iPad emulation, real taps): a task's ⋯
 * menu stays fully on screen next to its trigger, and the quest picker works with Safari's
 * focus model (a tapped button never takes the focus).
 */
import type { Page } from '@playwright/test';
import { test, expect, gotoLive, actionDone, reloadLive } from '../support/fixtures.ts';
import { createQuest, createTask, today, uid } from '../support/db.ts';
import { safariTapFocus } from '../support/touch.ts';

/** Scroll the page so `y` (a client coordinate) ends up in the middle of the screen. */
async function centre(page: Page, y: number) {
	await page.evaluate((y) => window.scrollBy(0, y - window.innerHeight / 2), y);
}

test('a long ⋯ menu for a task in the middle of a scrolled page is fully on screen; its last item works @mobile-only', async ({
	page,
	sql
}) => {
	const id = uid();
	const quest = await createQuest(sql, { name: `Menu ${id}` });
	const day = await today(sql);
	for (let i = 0; i < 10; i++)
		await createTask(sql, { title: `M${i} ${id}`, questId: quest.id, day });
	const title = `M5 ${id}`;
	await gotoLive(page, `/plan?day=${day}`);

	const trigger = page
		.getByRole('button', { name: `Actions for ${title}` })
		.locator('visible=true');
	await trigger.scrollIntoViewIfNeeded();
	await centre(page, (await trigger.boundingBox())!.y);
	await trigger.tap();

	const menu = page.getByRole('menu');
	const del = menu.getByRole('menuitem', { name: 'Delete' });
	await expect(del).toBeVisible();
	const m = await menu.evaluate((el) => {
		const r = el.getBoundingClientRect();
		return {
			top: r.top,
			bottom: r.bottom,
			left: r.left,
			right: r.right,
			clipped: el.scrollHeight > el.clientHeight + 1,
			vh: window.innerHeight,
			vw: window.innerWidth
		};
	});
	const t = (await trigger.boundingBox())!;
	// The whole menu is on screen, nothing hidden behind an inner scroll …
	expect(m.top).toBeGreaterThanOrEqual(0);
	expect(m.bottom).toBeLessThanOrEqual(m.vh);
	expect(m.left).toBeGreaterThanOrEqual(0);
	expect(m.right).toBeLessThanOrEqual(m.vw);
	expect(m.clipped).toBe(false);
	// … and it stays at its trigger: aligned with one of its edges (right-aligned, or
	// left-aligned when there is no room to its left, e.g. iPad's Monday column), touching or
	// covering it vertically.
	expect(Math.min(Math.abs(m.right - (t.x + t.width)), Math.abs(m.left - t.x))).toBeLessThan(2);
	expect(m.top).toBeLessThanOrEqual(t.y + t.height + 8);
	expect(m.bottom).toBeGreaterThanOrEqual(t.y - 8);

	// The last item is reachable with a tap.
	const done = actionDone(page, 'delete');
	await del.tap();
	await done;
	await expect
		.poll(async () => (await sql`select 1 from tasks where title = ${title}`).length)
		.toBe(0);
});

test('the quest picker works with Safari taps: in the add row and in the Edit dialog (saved, after reload) @mobile-only', async ({
	page,
	sql
}) => {
	await safariTapFocus(page);
	const id = uid();
	const first = await createQuest(sql, { name: `Pick A ${id}` });
	const second = await createQuest(sql, { name: `Pick B ${id}` });
	await gotoLive(page, '/');
	const form = page.locator('form.add[data-intent=add]');
	const titleField = form.getByPlaceholder('Add a task…');

	// The add row: open it, choose the quest first (the row must not fold under the finger).
	await titleField.tap();
	const picker = form.getByRole('button', { name: /^Quest: / });
	await picker.tap();
	await page.getByRole('menuitemradio', { name: first.name, exact: true }).tap();
	await expect(picker).toHaveAccessibleName(`Quest: ${first.name} (change)`);
	const title = `Picked ${id}`;
	await titleField.fill(title);
	const added = actionDone(page, 'add');
	await form.getByRole('button', { name: 'Add', exact: true }).tap();
	await added;
	await expect
		.poll(async () => (await sql`select quest_id from tasks where title = ${title}`)[0]?.quest_id)
		.toBe(first.id);

	// The Edit dialog (a sheet on phones): change the quest.
	await reloadLive(page);
	const row = page.getByTestId('today-list').locator('li.task', { hasText: title });
	await row.getByRole('button', { name: `Actions for ${title}` }).tap();
	await page.getByRole('menuitem', { name: 'Edit…' }).tap();
	const dialog = page.getByRole('dialog', { name: 'Edit task' });
	await expect(dialog.getByLabel('Title')).toHaveValue(title);
	await dialog.getByRole('button', { name: 'Choose quest' }).tap();
	await page.getByRole('menuitemradio', { name: second.name, exact: true }).tap();
	await expect(dialog.getByRole('menu')).toHaveCount(0);
	await dialog.getByRole('button', { name: 'Save' }).tap();
	await expect(dialog).toBeHidden();
	await expect
		.poll(async () => (await sql`select quest_id from tasks where title = ${title}`)[0]?.quest_id)
		.toBe(second.id);
	await reloadLive(page);
	await expect(page.getByTestId('today-list').locator('li.task', { hasText: title })).toContainText(
		second.name
	);
});
