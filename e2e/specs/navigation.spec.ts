/**
 * Navigation edges found by fuzzing: a form in the page that is still on screen while a
 * history Back loads the next route, and the document title after leaving a titled page.
 */
import { test, expect, gotoLive } from '../support/fixtures.ts';
import { createQuest, createTask, uid } from '../support/db.ts';

test('a task toggled while Back is still loading posts to its own page, not the next route', async ({
	page,
	sql
}) => {
	const quest = await createQuest(sql, { name: `Back quest ${uid()}` });
	const task = await createTask(sql, { title: `Back task ${uid()}`, questId: quest.id });

	await gotoLive(page, '/quests');
	await page.locator('.quest-card a.name', { hasText: quest.name }).click();
	await expect(page).toHaveURL(`/quests/${quest.id}`);
	const row = page.locator('li', { hasText: task.title });
	await expect(row.getByRole('button', { name: 'Mark as done' })).toBeVisible();

	// Hold the list's data so the quest page stays on screen while the URL already says
	// /quests (the browser changes it at once on Back; Kit swaps the page once data is in).
	let release!: () => void;
	const held = new Promise<void>((r) => (release = r));
	await page.route(/\/quests\/__data\.json/, async (route) => {
		await held;
		await route.continue().catch(() => {});
	});
	const listData = page.waitForRequest(/\/quests\/__data\.json/);
	await page.goBack({ waitUntil: 'commit' });
	await listData;
	await expect(page).toHaveURL('/quests');

	// /quests has no `toggle` action: a pathless `?/toggle` landed there (405, error page).
	const posted = page.waitForResponse(
		(r) => r.request().method() === 'POST' && new URL(r.url()).search.includes('/toggle')
	);
	await row.getByRole('button', { name: 'Mark as done' }).click();
	const res = await posted;
	expect(new URL(res.url()).pathname).toBe(`/quests/${quest.id}`);
	expect(res.status()).toBe(200);
	await expect
		.poll(async () => (await sql`select done_at from tasks where id = ${task.id}`)[0].done_at)
		.not.toBeNull();

	release();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^(Quests|.*Back quest.*)$/);
	await expect(page.getByText('Something went wrong')).toHaveCount(0);
});

test('Home replaces the title of the page before it, also after an error page', async ({
	page,
	console
}) => {
	console.allow(/status of 404/);
	await gotoLive(page, '/review');
	await expect(page).toHaveTitle('Weekly review · libe');
	await page.locator('nav a[href="/"]').first().click();
	await expect(page).toHaveURL('/');
	await expect(page).toHaveTitle('libe');

	await page.goto(`/no-such-page-${uid()}`);
	await expect(page).toHaveTitle('Page not found · libe');
	await page.getByRole('link', { name: 'Back to Home' }).click();
	await expect(page).toHaveURL('/');
	await expect(page.locator('main h1')).toBeVisible();
	await expect(page).toHaveTitle('libe');
});
