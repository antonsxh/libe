/**
 * Optimistic task mutations (`#lib/pending.svelte.ts`): a tap changes the list at once while
 * its request is still on the way (held back here with `page.route`), the change is in the DB
 * and survives a reload once the server answered, two quick taps end in the second one's state,
 * and a refused request is rolled back with a notice.
 */
import type { Locator, Page, Route } from '@playwright/test';
import { test, expect, gotoLive, reloadLive } from '../support/fixtures.ts';
import { addDays, createQuest, createTask, mondayOf, today, uid } from '../support/db.ts';

const todayList = (page: Page) => page.getByTestId('today-list');
const row = (scope: Locator | Page, title: string) => scope.locator('li.task', { hasText: title });
const column = (page: Page, day: string) => page.locator(`.col[data-day="${day}"]`);

/**
 * Hold back every POST of the form action `?/name` until `release()`. `requests()` counts the
 * held ones (so a test can wait until the tap's request really is on its way).
 */
async function hold(page: Page, name: string) {
	const held: Route[] = [];
	let open = false;
	await page.route(
		(url) => url.search.includes(`/${name}`),
		async (route) => {
			if (route.request().method() !== 'POST' || open) return route.continue();
			held.push(route);
		}
	);
	return {
		requests: () => held.length,
		async release() {
			open = true;
			// In order: the app sends one request at a time anyway.
			for (const route of held.splice(0)) await route.continue();
		}
	};
}

/** Answer every POST of `?/name` with a server error (the action never runs). */
async function refuse(page: Page, name: string) {
	await page.route(
		(url) => url.search.includes(`/${name}`),
		(route) =>
			route.request().method() === 'POST'
				? route.fulfill({ status: 500, contentType: 'text/plain', body: 'down' })
				: route.continue()
	);
}

async function taskRow(sql: Parameters<typeof createTask>[0], id: string) {
	const [r] = await sql`select day, done_at, sort_order from tasks where id = ${id}`;
	return r;
}

test('Home: check, add and Backlog show before the server answers, then persist @mobile', async ({
	page,
	sql
}) => {
	const id = uid();
	const day = await today(sql);
	const quest = await createQuest(sql, { name: `Fast ${id}` });
	const a = await createTask(sql, { title: `Check me ${id}`, questId: quest.id, day });
	const b = await createTask(sql, { title: `Shelve me ${id}`, questId: quest.id, day });
	await gotoLive(page, '/');
	const list = todayList(page);

	// Check: the row is done at once, while the request is held (nothing in the DB yet).
	const toggle = await hold(page, 'toggle');
	await row(list, a.title).getByRole('button', { name: 'Mark as done', exact: true }).click();
	await expect(row(list, a.title)).toHaveClass(/\bdone\b/);
	await expect.poll(toggle.requests).toBe(1);
	expect((await taskRow(sql, a.id)).done_at).toBeNull();

	// Add: the row is there before the answer; the field is empty for the next task.
	const add = await hold(page, 'add');
	const form = page.locator('form.add[data-intent=add]');
	const input = form.getByPlaceholder('Add a task…');
	await input.fill(`Added ${id}`);
	await input.press('Enter');
	await expect(row(list, `Added ${id}`)).toBeVisible();
	await expect(input).toHaveValue('');

	// Both answers arrive: everything is in the DB and survives a reload.
	await toggle.release();
	await add.release();
	await expect.poll(async () => (await taskRow(sql, a.id)).done_at).not.toBeNull();
	await expect
		.poll(async () => (await sql`select day from tasks where title = ${`Added ${id}`}`).length)
		.toBe(1);
	// The row on the page is the stored one, and takes taps now.
	const [added] = await sql`select id from tasks where title = ${`Added ${id}`}`;
	await expect(row(list, `Added ${id}`)).toHaveAttribute('data-task', added.id);
	await expect(row(list, `Added ${id}`)).not.toHaveAttribute('inert');

	// Backlog (⋯ menu): the row leaves Today at once.
	const shelve = await hold(page, 'toBacklog');
	await row(list, b.title)
		.getByRole('button', { name: `Actions for ${b.title}` })
		.click();
	await page.getByRole('menuitem', { name: 'Move to backlog' }).click();
	await expect(row(list, b.title)).toHaveCount(0);
	await expect.poll(shelve.requests).toBe(1);
	expect((await taskRow(sql, b.id)).day).toBe(day);
	await shelve.release();
	await expect.poll(async () => (await taskRow(sql, b.id)).day).toBeNull();

	await reloadLive(page);
	await expect(row(list, a.title)).toHaveClass(/\bdone\b/);
	await expect(row(list, `Added ${id}`)).toBeVisible();
	await expect(row(list, b.title)).toHaveCount(0);
});

test('Home: two quick taps on one check end in the second state', async ({ page, sql }) => {
	const id = uid();
	const day = await today(sql);
	const t = await createTask(sql, { title: `Twice ${id}`, day });
	await gotoLive(page, '/');
	const list = todayList(page);

	let answered = 0;
	page.on('response', (r) => {
		if (r.request().method() === 'POST' && new URL(r.url()).search.includes('/toggle'))
			answered += 1;
	});
	const toggle = await hold(page, 'toggle');
	await row(list, t.title).getByRole('button', { name: 'Mark as done', exact: true }).click();
	await row(list, t.title).getByRole('button', { name: 'Mark as not done', exact: true }).click();
	await expect(row(list, t.title)).not.toHaveClass(/\bdone\b/);
	await toggle.release();
	// Both requests ran, one after the other; the row never flipped back to "done".
	await expect.poll(() => answered).toBe(2);
	await expect(row(list, t.title)).not.toHaveClass(/\bdone\b/);
	await reloadLive(page);
	await expect(row(list, t.title)).not.toHaveClass(/\bdone\b/);
	expect((await taskRow(sql, t.id)).done_at).toBeNull();
});

test('Plan: a move to another day shows in that column before the answer and persists', async ({
	page,
	sql
}) => {
	const id = uid();
	const monday = addDays(mondayOf(await today(sql)), 7);
	const tue = addDays(monday, 1);
	const fri = addDays(monday, 4);
	const quest = await createQuest(sql, { name: `Board ${id}` });
	const t = await createTask(sql, { title: `Move me ${id}`, questId: quest.id, day: tue });
	await gotoLive(page, `/plan?week=${monday}`);

	const move = await hold(page, 'moveTo');
	await row(column(page, tue), t.title)
		.getByRole('button', { name: `Actions for ${t.title}` })
		.click();
	await page.getByRole('menuitem', { name: /^Move to Friday/ }).click();
	await expect(row(column(page, fri), t.title)).toBeVisible();
	await expect(row(column(page, tue), t.title)).toHaveCount(0);
	await expect.poll(move.requests).toBe(1);
	expect((await taskRow(sql, t.id)).day).toBe(tue);

	await move.release();
	await expect.poll(async () => (await taskRow(sql, t.id)).day).toBe(fri);
	await reloadLive(page);
	await expect(row(column(page, fri), t.title)).toBeVisible();
});

test('a refused change is rolled back with a notice @mobile', async ({ page, sql, console }) => {
	console.allow(/status of 500/);
	const id = uid();
	const day = await today(sql);
	const t = await createTask(sql, { title: `Refused ${id}`, day });
	await gotoLive(page, '/');
	const list = todayList(page);

	await refuse(page, 'toggle');
	await row(list, t.title).getByRole('button', { name: 'Mark as done', exact: true }).click();
	await expect(page.getByTestId('pending-notice')).toBeVisible();
	await expect(row(list, t.title)).not.toHaveClass(/\bdone\b/);
	expect((await taskRow(sql, t.id)).done_at).toBeNull();
});

test('Plan: a refused move puts the row back in its day', async ({ page, sql, console }) => {
	console.allow(/status of 500/);
	const id = uid();
	const monday = addDays(mondayOf(await today(sql)), 7);
	const tue = addDays(monday, 1);
	const t = await createTask(sql, { title: `Stay ${id}`, day: tue });
	await gotoLive(page, `/plan?week=${monday}&other=${tue}`);

	await refuse(page, 'nextDay');
	await row(column(page, tue), t.title)
		.getByRole('button', { name: `Actions for ${t.title}` })
		.click();
	await page.getByRole('menuitem', { name: 'Move to next day' }).click();
	await expect(page.getByTestId('pending-notice')).toBeVisible();
	await expect(row(column(page, tue), t.title)).toBeVisible();
	await expect(row(column(page, addDays(tue, 1)), t.title)).toHaveCount(0);
	expect((await taskRow(sql, t.id)).day).toBe(tue);
});
