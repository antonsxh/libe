/**
 * Subscribed calendars (#46): Settings → Calendars adds an ICS feed by its link (checked on
 * the server before anything is stored), the Calendar shows its events — timed ones in the
 * grid at their wall-clock time, all-day ones under the day — and a feed can be hidden again.
 * The server keeps the last good copy: pages show it at once, a stale feed is fetched again in
 * the background and its news reach the open page; a feed that is down keeps showing what it had.
 *
 * Feeds come from a local fake calendar host (`fake-ics.ts`); subscriptions are global state,
 * so every test removes them again.
 */
import { TIME_ZONE } from '../support/env.ts';
import type { Page } from '@playwright/test';
import { test, expect, actionDone, gotoLive, reloadLive } from '../support/fixtures.ts';
import { today, uid, type Sql } from '../support/db.ts';
import { FakeCalendarHost, ics, icsDay } from '../support/fake-ics.ts';
import { isPhone } from '../support/settings.ts';

const host = new FakeCalendarHost();
test.beforeAll(() => host.start());
test.afterAll(() => host.stop());
test.afterEach(async ({ sql }) => {
	await sql`delete from calendar_feeds`;
});

/** Settings at the Calendars list: the grouped list on phones, the section's pane wider. */
async function openCalendars(page: Page) {
	if (isPhone(page)) {
		await gotoLive(page, '/settings');
		return page.getByTestId('settings-list');
	}
	await gotoLive(page, '/settings?section=calendars');
	return page.getByRole('region', { name: 'Calendars' });
}

const feedEvent = (page: Page, title: string) =>
	page.locator('.cal [data-feed-event]').filter({ hasText: title });

type FeedRow = { name: string; enabled: boolean; synced_at: Date | null; error: string | null };
async function feedRow(sql: Sql, url: string): Promise<FeedRow | undefined> {
	const [row] = await sql<FeedRow[]>`
		select name, enabled, synced_at, error from calendar_feeds where url = ${url}`;
	return row;
}

test('a subscribed calendar shows its events in the Calendar and can be hidden again @mobile', async ({
	page,
	sql
}) => {
	const day = await today(sql);
	const id = uid();
	const [calName, lecture, holiday] = [`Timetable ${id}`, `Lecture ${id}`, `Holiday ${id}`];
	const url = host.feed(
		ics(
			calName,
			[
				`UID:lecture-${id}`,
				`DTSTART;TZID=${TIME_ZONE}:${icsDay(day)}T100000`,
				`DTEND;TZID=${TIME_ZONE}:${icsDay(day)}T113000`,
				`SUMMARY:${lecture}`,
				`LOCATION:Room ${id}`
			],
			[`UID:holiday-${id}`, `DTSTART;VALUE=DATE:${icsDay(day)}`, `SUMMARY:${holiday}`]
		)
	);

	const list = await openCalendars(page);
	await list.getByRole('button', { name: 'Add calendar' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add calendar' });
	await dialog.getByTestId('calendar-url').fill(url);
	let done = actionDone(page, 'addCalendar');
	await dialog.getByRole('button', { name: 'Add calendar' }).click();
	await done;
	await expect(dialog).toBeHidden();
	// No name typed: the feed's own name (X-WR-CALNAME).
	await expect.poll(async () => (await feedRow(sql, url))?.name).toBe(calName);
	expect((await feedRow(sql, url))?.synced_at).not.toBeNull();
	await expect(page.getByTestId('calendar-row').filter({ hasText: calName })).toBeVisible();

	await gotoLive(page, '/calendar');
	const block = feedEvent(page, lecture);
	await expect(block).toBeVisible();
	// 10:00–11:30 in the server zone (the grid's minutes of day).
	expect(await block.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--t'))).toBe(
		'600'
	);
	await expect(feedEvent(page, holiday)).toBeVisible();
	await block.click();
	const details = page.getByTestId('feed-event-dialog');
	await expect(details).toContainText(`Room ${id}`);
	await expect(details).toContainText(calName);
	await page.keyboard.press('Escape');
	await expect(details).toBeHidden();

	// Hide it: the switch saves itself, the Calendar no longer shows its events.
	await openCalendars(page);
	await page.getByTestId('calendar-row').filter({ hasText: calName }).click();
	const sheet = page.getByRole('dialog', { name: calName });
	done = actionDone(page, 'updateCalendar');
	await sheet.getByRole('switch', { name: 'Show in Calendar' }).click();
	await done;
	await expect.poll(async () => (await feedRow(sql, url))?.enabled).toBe(false);

	await gotoLive(page, '/calendar');
	await expect(feedEvent(page, lecture)).toHaveCount(0);
	await expect(feedEvent(page, holiday)).toHaveCount(0);
});

test('a link that is not a calendar is refused and nothing is stored', async ({
	page,
	sql,
	console
}) => {
	console.allow(/status of 400/);
	const url = host.feed('<!doctype html><title>Login</title>', { type: 'text/html' });
	const list = await openCalendars(page);
	await list.getByRole('button', { name: 'Add calendar' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add calendar' });
	await dialog.getByTestId('calendar-url').fill(url);
	await dialog.getByRole('button', { name: 'Add calendar' }).click();
	await expect(dialog.getByRole('alert')).toHaveText(
		'This link doesn’t lead to a calendar (iCal / ICS).'
	);
	expect(host.hits(url)).toBe(1);
	expect(await feedRow(sql, url)).toBeUndefined();

	await dialog.getByTestId('calendar-url').fill('ftp://example.com/cal.ics');
	await dialog.getByRole('button', { name: 'Add calendar' }).click();
	await expect(dialog.getByRole('alert')).toContainText('https://');
	expect((await sql`select count(*)::int as n from calendar_feeds`)[0].n).toBe(0);
});

test('a stale feed is fetched again when the Calendar opens; while it is down the stored copy stays', async ({
	page,
	sql
}) => {
	const day = await today(sql);
	const id = uid();
	const event = (title: string) => [
		`UID:e-${id}`,
		`DTSTART;TZID=${TIME_ZONE}:${icsDay(day)}T140000`,
		`DTEND;TZID=${TIME_ZONE}:${icsDay(day)}T150000`,
		`SUMMARY:${title}`
	];
	const [first, second] = [`Seminar ${id}`, `Seminar moved ${id}`];
	const url = host.feed(ics(null, event(first)));
	// Subscribed, but never fetched yet: opening the Calendar fetches it.
	await sql`insert into calendar_feeds (name, url, color) values (${`Feed ${id}`}, ${url}, 'teal')`;
	const age = (min: number) =>
		sql`update calendar_feeds set checked_at = now() - make_interval(mins => ${min}) where url = ${url}`;

	await gotoLive(page, '/calendar');
	await expect(feedEvent(page, first)).toBeVisible();
	expect(host.hits(url)).toBe(1);

	// Fresh (< 15 min): a reload uses the stored copy, no new request.
	await reloadLive(page);
	await expect(feedEvent(page, first)).toBeVisible();
	expect(host.hits(url)).toBe(1);

	// Stale and down: fetched again, the error is kept, the stored events stay.
	host.set(url, 'down', { status: 503, type: 'text/plain' });
	await age(20);
	await reloadLive(page);
	await expect(feedEvent(page, first)).toBeVisible();
	await expect.poll(async () => (await feedRow(sql, url))?.error).toBe('calendarHttpError');
	expect(host.hits(url)).toBe(2);

	// Stale again and back with a change: the Calendar shows the new copy.
	host.set(url, ics(null, event(second)));
	await age(20);
	await reloadLive(page);
	await expect(feedEvent(page, second)).toBeVisible();
	await expect(feedEvent(page, first)).toHaveCount(0);
	expect((await feedRow(sql, url))?.error).toBeNull();
});

test('a slow feed holds nothing up: the stored copy shows, new events reach the open page', async ({
	page,
	sql
}) => {
	const day = await today(sql);
	const id = uid();
	// All day: Home's timeline drops a timed event an hour after it ends, so one would be missing
	// there in the evening.
	const event = (title: string) =>
		ics(null, [`UID:slow-${id}`, `DTSTART;VALUE=DATE:${icsDay(day)}`, `SUMMARY:${title}`]);
	const titles = [`Stored ${id}`, `Moved ${id}`, `Moved again ${id}`];
	const url = host.feed(event(titles[0]));
	await sql`insert into calendar_feeds (name, url, color) values (${`Feed ${id}`}, ${url}, 'teal')`;
	await gotoLive(page, '/calendar');
	await expect(feedEvent(page, titles[0])).toBeVisible();

	const onHome = (title: string) => page.locator('[data-feed-event]').filter({ hasText: title });
	for (const [i, path, shown] of [
		[1, '/calendar', feedEvent],
		[2, '/', (_: Page, title: string) => onHome(title)]
	] as const) {
		host.set(url, event(titles[i]));
		const answer = host.hold(url);
		await sql`update calendar_feeds set checked_at = now() - interval '20 minutes' where url = ${url}`;
		await gotoLive(page, path);
		// The feed was asked and hasn't answered yet.
		await expect.poll(() => host.hits(url)).toBe(i + 1);
		await expect(shown(page, titles[i - 1])).toBeVisible();
		answer();
		// No reload, no tap.
		await expect(shown(page, titles[i])).toBeVisible();
		await expect(shown(page, titles[i - 1])).toHaveCount(0);
	}
});
