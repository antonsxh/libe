/**
 * Settings → Labs (#48) and its first lab, accountability webhooks: the Labs switch reveals
 * the webhooks, "Send test" delivers today's review signed with the webhook's secret, and the
 * scheduler sends yesterday's review once a webhook is due — once per webhook, retrying a
 * receiver that fails.
 *
 * Reviews go to a local fake receiver (`fake-webhook.ts`). Labs and webhooks are global
 * state, so every test turns Labs off and removes the webhooks again.
 */
import type { Page } from '@playwright/test';
import { test, expect, actionDone, gotoLive, reloadLive } from '../support/fixtures.ts';
import { addDays, createQuest, createSession, createTask, today, uid } from '../support/db.ts';
import { FakeWebhookReceiver, signedWith } from '../support/fake-webhook.ts';
import { isPhone } from '../support/settings.ts';

const receiver = new FakeWebhookReceiver();
test.beforeAll(() => receiver.start());
test.afterAll(() => receiver.stop());
const reset = async ({ sql }: { sql: import('../support/db.ts').Sql }) => {
	await sql`delete from webhooks`;
	await sql`update settings set labs = '{}'`;
};
test.beforeEach(reset);
test.afterEach(reset);

/** Settings at Labs: the grouped list on phones, the section's pane wider. */
async function openLabs(page: Page) {
	if (isPhone(page)) {
		await gotoLive(page, '/settings');
		return page.getByTestId('settings-list');
	}
	await gotoLive(page, '/settings?section=labs');
	return page.getByRole('region', { name: 'Labs' });
}

async function toggleWebhooksLab(page: Page) {
	const done = actionDone(page, 'labs');
	await page.getByTestId('lab-webhooks').click();
	await done;
}

test('the Labs switch reveals webhooks; "Send test" delivers a signed review @mobile', async ({
	page,
	sql
}) => {
	const url = receiver.url();
	const labs = await openLabs(page);
	await expect(labs.getByRole('button', { name: 'Add webhook' })).toHaveCount(0);
	await toggleWebhooksLab(page);
	const [{ labs: stored }] = await sql`select labs from settings where id = 1`;
	expect(stored).toEqual(['webhooks']);

	await labs.getByRole('button', { name: 'Add webhook' }).click();
	const add = page.getByRole('dialog', { name: 'Add webhook' });
	await add.getByTestId('webhook-url').fill(url);
	let done = actionDone(page, 'addWebhook');
	await add.getByRole('button', { name: 'Add webhook' }).click();
	await done;
	// No name typed: the host. The new webhook's sheet opens with its secret.
	const sheet = page.getByRole('dialog', { name: '127.0.0.1' });
	await expect(sheet.getByTestId('webhook-secret')).toBeVisible();
	const [hook] = await sql`select id, secret, events from webhooks where url = ${url}`;
	expect(hook.events).toEqual(['daily_review', 'weekly_review']);
	await expect(sheet.getByTestId('webhook-secret')).toHaveText(hook.secret);

	done = actionDone(page, 'testWebhook');
	await sheet.getByTestId('webhook-test').click();
	await done;
	await expect(sheet.getByTestId('webhook-test-result')).toContainText('HTTP 202');

	const [request] = receiver.received(url);
	expect(signedWith(request, hook.secret)).toBe(true);
	expect(request.headers['content-type']).toBe('application/json');
	expect(request.headers['x-libe-event']).toBe('test');
	const body = JSON.parse(request.body);
	expect(body.schema).toBe('libe.review.v1');
	expect(body.deliveryId).toBe(request.headers['x-libe-delivery-id']);
	expect(body.period).toMatchObject({ from: await today(sql), partial: true });

	await reloadLive(page);
	await expect(page.getByTestId('webhook-row')).toContainText('Sent just now');
});

test('an invalid webhook URL is refused and nothing is stored', async ({ page, sql, console }) => {
	console.allow(/status of 400/);
	const labs = await openLabs(page);
	await toggleWebhooksLab(page);
	await labs.getByRole('button', { name: 'Add webhook' }).click();
	const add = page.getByRole('dialog', { name: 'Add webhook' });
	await add.getByTestId('webhook-url').fill('ftp://127.0.0.1/hook');
	const done = actionDone(page, 'addWebhook');
	await add.getByRole('button', { name: 'Add webhook' }).click();
	await done;
	await expect(add.getByRole('alert')).toHaveText('Use a URL that starts with https://.');
	expect((await sql`select count(*)::int as n from webhooks`)[0].n).toBe(0);
});

test('the scheduler sends yesterday’s review once per webhook and retries a failing one', async ({
	page,
	sql
}) => {
	const day = addDays(await today(sql), -1);
	const quest = await createQuest(sql, { name: `Webhook quest ${uid()}` });
	const task = await createTask(sql, {
		title: `Reviewed ${uid()}`,
		questId: quest.id,
		day,
		durationMin: 30
	});
	await createSession(sql, { taskId: task.id, day, start: '10:00', minutes: 40 });

	const okUrl = receiver.url();
	const failUrl = receiver.url(503);
	// Created before yesterday ended: yesterday's review is due.
	for (const url of [okUrl, failUrl])
		await sql`
			insert into webhooks (name, url, secret, events, created_at)
			values (${uid()}, ${url}, ${'secret-' + uid()}, '{daily_review}', now() - interval '3 days')`;

	// Turning the lab on runs a pass at once.
	await openLabs(page);
	await toggleWebhooksLab(page);
	await expect.poll(() => receiver.received(okUrl).length).toBe(1);
	const [request] = receiver.received(okUrl);
	const [okHook] = await sql`select secret from webhooks where url = ${okUrl}`;
	expect(signedWith(request, okHook.secret)).toBe(true);
	expect(request.headers['x-libe-delivery-id']).toBe(`daily_review:${day}`);
	const body = JSON.parse(request.body);
	expect(body.period).toMatchObject({ kind: 'day', from: day, to: day, partial: false });
	expect(body.tasks).toContainEqual(
		expect.objectContaining({ title: task.title, quest: quest.name, plannedMin: 30, loggedMin: 40 })
	);
	expect(body.totals.loggedMin).toBeGreaterThanOrEqual(40);

	// The failing receiver keeps its delivery pending for a retry.
	const failed = () => sql`
		select d.status, d.attempts, d.last_status, d.next_attempt_at > now() as later
		from webhook_deliveries d join webhooks w on w.id = d.webhook_id where w.url = ${failUrl}`;
	await expect
		.poll(async () => (await failed())[0])
		.toMatchObject({ status: 'pending', attempts: 1, last_status: 503, later: true });

	// The retry is due and the receiver is back: the next pass delivers it — and doesn't send
	// the first webhook's review again.
	receiver.setStatus(failUrl, 202);
	await sql`
		update webhook_deliveries set next_attempt_at = now() - interval '1 second'
		where webhook_id = (select id from webhooks where url = ${failUrl})`;
	await toggleWebhooksLab(page); // off
	await toggleWebhooksLab(page); // on → a pass
	await expect
		.poll(async () => (await failed())[0])
		.toMatchObject({ status: 'delivered', attempts: 2 });
	expect(receiver.received(failUrl)).toHaveLength(2);
	expect(receiver.received(failUrl)[1].body).toBe(receiver.received(failUrl)[0].body);
	expect(receiver.received(okUrl)).toHaveLength(1);
});
