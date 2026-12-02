/**
 * Accountability webhooks (Settings → Labs, #48): the Labs switches, the webhooks, building a
 * review and sending it. Pure rules (validation, when a review is due, retries, the payload)
 * live in `#lib/webhooks.ts`; `server/webhook-scheduler.ts` calls {@link runWebhooks}.
 *
 * Sending is an SSRF surface like the calendar fetch: the URL's host must resolve to public
 * addresses and use https unless `LIBE_WEBHOOK_ALLOW_PRIVATE` is set; redirects are not
 * followed, a request times out after {@link SEND_TIMEOUT_MS} and the answer's body is never
 * read. A delivery is claimed with a compare-and-set before each attempt, so the scheduler and
 * "Send test" never send the same delivery twice at once.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { and, asc, desc, eq, gte, inArray, lt, lte, notInArray, sql } from 'drizzle-orm';
import { LIBE_WEBHOOK_ALLOW_PRIVATE } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import {
	quests,
	sessions,
	settings,
	tasks,
	webhookDeliveries,
	webhooks
} from '#lib/server/db/schema.ts';
import { checkPublicHost, safeFetch } from '#lib/server/outbound.ts';
import { getRequestSettings } from '#lib/server/settings.ts';
import { loadStreakBase } from '#lib/server/streak.ts';
import { listOverdue } from '#lib/server/tasks.ts';
import { ensureOccurrences } from '#lib/server/recurrence.ts';
import { serverTimeZone } from '#lib/server/calendar.ts';
import { SERVER_VERSION } from '#lib/server/version.ts';
import { todayISO, type ISODay } from '#lib/dates.ts';
import { dayBounds } from '#lib/manual-log.ts';
import { liveStreak } from '#lib/streak.ts';
import { sessionMinutes } from '#lib/stats-core.ts';
import { toLabs, type LabFeature } from '#lib/labs.ts';
import {
	HEADER_DELIVERY,
	HEADER_EVENT,
	HEADER_SIGNATURE,
	SIGNATURE_PREFIX,
	WEBHOOKS_MAX,
	buildReviewPayload,
	defaultWebhookName,
	dueReviews,
	parseWebhookUrl,
	retryDelay,
	toWebhookEvents,
	type DeliveryEvent,
	type ReviewTaskInput,
	type WebhookEvent
} from '#lib/webhooks.ts';
import type { ErrorCode } from '#lib/i18n/index.ts';

const SEND_TIMEOUT_MS = 10_000;
/** A claimed attempt blocks the delivery this long (a crash mid-send retries after it). */
const LEASE_MS = 2 * 60_000;
/** Deliveries kept per webhook (the newest; Settings shows a few). */
const KEEP_DELIVERIES = 20;
/** Deliveries Settings shows per webhook. */
const SHOWN_DELIVERIES = 5;

export const allowPrivateWebhooks = (): boolean => LIBE_WEBHOOK_ALLOW_PRIVATE;

/* ── Labs ───────────────────────────────────────────────────────────────── */

export async function getLabs(): Promise<LabFeature[]> {
	const [row] = await db.select({ labs: settings.labs }).from(settings).where(eq(settings.id, 1));
	return toLabs(row?.labs);
}

export async function saveLabs(labs: LabFeature[]): Promise<void> {
	const cols = { labs, updatedAt: new Date() };
	await db
		.insert(settings)
		.values({ id: 1, ...cols })
		.onConflictDoUpdate({ target: settings.id, set: cols });
}

/* ── Webhooks ───────────────────────────────────────────────────────────── */

export interface DeliveryInfo {
	id: string;
	event: DeliveryEvent;
	status: 'pending' | 'delivered' | 'failed';
	attempts: number;
	lastStatus: number | null;
	error: ErrorCode | null;
	createdAt: Date;
	deliveredAt: Date | null;
	nextAttemptAt: Date;
}

export interface WebhookInfo {
	id: string;
	name: string;
	url: string;
	secret: string;
	events: WebhookEvent[];
	enabled: boolean;
	createdAt: Date;
	/** Newest first, at most {@link SHOWN_DELIVERIES}. */
	deliveries: DeliveryInfo[];
}

/** Every webhook (oldest first) with its latest deliveries. */
export async function listWebhooks(): Promise<WebhookInfo[]> {
	const rows = await db.select().from(webhooks).orderBy(asc(webhooks.createdAt));
	if (rows.length === 0) return [];
	const ranked = db
		.select({
			id: webhookDeliveries.id,
			webhookId: webhookDeliveries.webhookId,
			event: webhookDeliveries.event,
			status: webhookDeliveries.status,
			attempts: webhookDeliveries.attempts,
			lastStatus: webhookDeliveries.lastStatus,
			error: webhookDeliveries.error,
			createdAt: webhookDeliveries.createdAt,
			deliveredAt: webhookDeliveries.deliveredAt,
			nextAttemptAt: webhookDeliveries.nextAttemptAt,
			rank: sql<number>`row_number() over (partition by ${webhookDeliveries.webhookId} order by ${webhookDeliveries.createdAt} desc)`.as(
				'rank'
			)
		})
		.from(webhookDeliveries)
		.as('ranked');
	const deliveries = await db
		.select()
		.from(ranked)
		.where(lte(ranked.rank, SHOWN_DELIVERIES))
		.orderBy(desc(ranked.createdAt));
	return rows.map((w) => ({
		id: w.id,
		name: w.name,
		url: w.url,
		secret: w.secret,
		events: toWebhookEvents(w.events),
		enabled: w.enabled,
		createdAt: w.createdAt,
		deliveries: deliveries
			.filter((d) => d.webhookId === w.id)
			.map(({ webhookId: _w, rank: _r, ...d }) => ({
				...d,
				event: d.event as DeliveryEvent,
				status: d.status as DeliveryInfo['status'],
				error: (d.error as ErrorCode | null) ?? null
			}))
	}));
}

const newSecret = () => randomBytes(32).toString('base64url');

/** A URL a webhook may use: valid, https (unless private is allowed), a public host. */
async function checkUrl(
	raw: unknown
): Promise<{ ok: true; value: string } | { ok: false; error: ErrorCode }> {
	const url = parseWebhookUrl(raw, { allowInsecure: LIBE_WEBHOOK_ALLOW_PRIVATE });
	if (!url.ok) return url;
	const blocked = await checkPublicHost(new URL(url.value).hostname, LIBE_WEBHOOK_ALLOW_PRIVATE);
	if (blocked === 'private') return { ok: false, error: 'webhookUrlPrivate' };
	if (blocked === 'unreachable') return { ok: false, error: 'webhookUnreachable' };
	return url;
}

/** Adds a webhook (name/events already validated) with a fresh secret. */
export async function addWebhook(input: {
	url: unknown;
	name: string | null;
	events: WebhookEvent[];
}): Promise<{ ok: true; id: string } | { ok: false; error: ErrorCode }> {
	const url = await checkUrl(input.url);
	if (!url.ok) return url;
	const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(webhooks);
	if (n >= WEBHOOKS_MAX) return { ok: false, error: 'webhookLimit' };
	const [row] = await db
		.insert(webhooks)
		.values({
			name: input.name ?? defaultWebhookName(url.value),
			url: url.value,
			secret: newSecret(),
			events: input.events
		})
		.returning({ id: webhooks.id });
	return { ok: true, id: row.id };
}

/** Name, URL, events and the switch (name/events already validated). */
export async function updateWebhook(
	id: string,
	values: { name: string; url: unknown; events: WebhookEvent[]; enabled: boolean }
): Promise<{ ok: true } | { ok: false; error: ErrorCode | 'unknown' }> {
	const url = await checkUrl(values.url);
	if (!url.ok) return url;
	const rows = await db
		.update(webhooks)
		.set({ ...values, url: url.value })
		.where(eq(webhooks.id, id))
		.returning({ id: webhooks.id });
	return rows.length > 0 ? { ok: true } : { ok: false, error: 'unknown' };
}

/** A new signing secret (the receiver must be told). False for an unknown id. */
export async function rotateWebhookSecret(id: string): Promise<boolean> {
	const rows = await db
		.update(webhooks)
		.set({ secret: newSecret() })
		.where(eq(webhooks.id, id))
		.returning({ id: webhooks.id });
	return rows.length > 0;
}

export async function deleteWebhook(id: string): Promise<boolean> {
	const rows = await db.delete(webhooks).where(eq(webhooks.id, id)).returning({ id: webhooks.id });
	return rows.length > 0;
}

/* ── The review ─────────────────────────────────────────────────────────── */

/**
 * The review of `from‥to` as the JSON body a webhook receives (`buildReviewPayload`). The
 * streak is the one through yesterday — plus today's minutes for a partial review of today.
 */
export async function buildReviewBody(review: {
	event: DeliveryEvent;
	key: string;
	from: ISODay;
	to: ISODay;
	partial: boolean;
}): Promise<string> {
	const timeZone = serverTimeZone();
	const today = todayISO(timeZone);
	if (review.to >= today) await ensureOccurrences(review.from, review.to, today);
	const start = dayBounds(review.from, timeZone).start;
	const end = dayBounds(review.to, timeZone).end;
	const { dailyGoalMin, streakRestDays } = await getRequestSettings();

	const [sessionRows, taskRows, overdueRows, questRows, streakBase] = await Promise.all([
		db
			.select({
				taskId: sessions.taskId,
				questId: tasks.questId,
				startedAt: sessions.startedAt,
				endedAt: sessions.endedAt,
				pausedMs: sessions.pausedMs,
				durationMin: sessions.durationMin
			})
			.from(sessions)
			.innerJoin(tasks, eq(tasks.id, sessions.taskId))
			.where(
				and(
					eq(sessions.state, 'completed'),
					gte(sessions.startedAt, start),
					lt(sessions.startedAt, end)
				)
			),
		db
			.select({
				id: tasks.id,
				title: tasks.title,
				questId: tasks.questId,
				questName: quests.name,
				day: tasks.day,
				durationMin: tasks.durationMin,
				doneAt: tasks.doneAt
			})
			.from(tasks)
			.leftJoin(quests, eq(quests.id, tasks.questId))
			.where(and(gte(tasks.day, review.from), lte(tasks.day, review.to)))
			.orderBy(asc(tasks.day), asc(tasks.order), asc(tasks.createdAt)),
		listOverdue(today),
		db
			.select({
				id: quests.id,
				name: quests.name,
				icon: quests.icon,
				weeklyBudgetH: quests.weeklyBudgetH,
				closedAt: quests.closedAt
			})
			.from(quests)
			.orderBy(asc(quests.order), asc(quests.createdAt)),
		loadStreakBase(dailyGoalMin, streakRestDays)
	]);

	const sessionsInPeriod = sessionRows.map((s) => ({ ...s, day: todayISO(timeZone, s.startedAt) }));
	const todayMin = sessionsInPeriod
		.filter((s) => s.day === today)
		.reduce((sum, s) => sum + sessionMinutes(s), 0);
	const streak = review.partial
		? liveStreak(streakBase, todayMin)
		: { current: streakBase.before, longest: streakBase.longestBefore };
	const overdue: ReviewTaskInput[] = overdueRows.map((t) => ({
		id: t.id,
		title: t.title,
		questId: t.questId,
		questName: t.questName,
		day: t.day,
		durationMin: t.durationMin,
		doneAt: t.doneAt
	}));

	const payload = buildReviewPayload({
		event: review.event,
		key: review.key,
		generatedAt: new Date(),
		timeZone,
		from: review.from,
		to: review.to,
		partial: review.partial,
		dailyGoalMin,
		restMask: streakRestDays,
		sessions: sessionsInPeriod,
		tasks: taskRows,
		overdue,
		quests: questRows.map(({ closedAt, ...q }) => ({ ...q, closed: closedAt !== null })),
		streak: { current: streak.current, longest: streak.longest }
	});
	return JSON.stringify(payload);
}

/* ── Sending ────────────────────────────────────────────────────────────── */

export function signBody(secret: string, body: string): string {
	return SIGNATURE_PREFIX + createHmac('sha256', secret).update(body).digest('hex');
}

type SendResult =
	| { ok: true; status: number }
	| { ok: false; status: number; error: ErrorCode; retryable: boolean };

/** One POST of a delivery (never follows redirects, never reads the answer). */
async function send(
	hook: { url: string; secret: string },
	delivery: { event: string; key: string; body: string }
): Promise<SendResult> {
	const checked = await checkUrl(hook.url);
	if (!checked.ok)
		return {
			ok: false,
			status: 0,
			error: checked.error,
			retryable: checked.error === 'webhookUnreachable'
		};
	// Resolved, checked and connected in one step (see `safeFetch`), so a DNS answer that
	// changes after `checkUrl` cannot redirect the request to a private address.
	const res = await safeFetch(
		new URL(checked.value),
		{
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				'user-agent': `libe/${SERVER_VERSION}`,
				[HEADER_EVENT]: delivery.event,
				[HEADER_DELIVERY]: delivery.key,
				[HEADER_SIGNATURE]: signBody(hook.secret, delivery.body)
			},
			body: delivery.body
		},
		{ allowPrivate: LIBE_WEBHOOK_ALLOW_PRIVATE, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) }
	);
	if (!res.ok)
		return {
			ok: false,
			status: 0,
			error: res.error === 'private' ? 'webhookUrlPrivate' : 'webhookUnreachable',
			retryable: res.error !== 'private'
		};
	if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status };
	return { ok: false, status: res.status, error: 'webhookHttpError', retryable: true };
}

/** Sends a claimed delivery and stores the outcome. */
async function attempt(
	delivery: { id: string; event: string; key: string; body: string; attempts: number },
	hook: { url: string; secret: string },
	opts: { retry: boolean }
): Promise<SendResult> {
	const result = await send(hook, delivery);
	const now = Date.now();
	if (result.ok) {
		await db
			.update(webhookDeliveries)
			.set({
				status: 'delivered',
				lastStatus: result.status,
				error: null,
				deliveredAt: new Date(now)
			})
			.where(eq(webhookDeliveries.id, delivery.id));
		return result;
	}
	const delay =
		opts.retry && result.retryable ? retryDelay(delivery.attempts, result.status) : null;
	await db
		.update(webhookDeliveries)
		.set({
			status: delay === null ? 'failed' : 'pending',
			nextAttemptAt: new Date(now + (delay ?? 0)),
			lastStatus: result.status || null,
			error: result.error
		})
		.where(eq(webhookDeliveries.id, delivery.id));
	return result;
}

/** Keeps the newest {@link KEEP_DELIVERIES} deliveries of a webhook. */
async function prune(webhookId: string): Promise<void> {
	const keep = db
		.select({ id: webhookDeliveries.id })
		.from(webhookDeliveries)
		.where(eq(webhookDeliveries.webhookId, webhookId))
		.orderBy(desc(webhookDeliveries.createdAt))
		.limit(KEEP_DELIVERIES);
	await db
		.delete(webhookDeliveries)
		.where(and(eq(webhookDeliveries.webhookId, webhookId), notInArray(webhookDeliveries.id, keep)));
}

/**
 * "Send test": a review of today so far (`event: test`, a fresh delivery id), sent now and
 * not retried. Null for an unknown webhook.
 */
export async function sendTestWebhook(id: string): Promise<SendResult | null> {
	const [hook] = await db.select().from(webhooks).where(eq(webhooks.id, id));
	if (!hook) return null;
	const today = todayISO(serverTimeZone());
	const key = `test:${new Date().toISOString()}`;
	const body = await buildReviewBody({ event: 'test', key, from: today, to: today, partial: true });
	// Inserted already claimed (attempt 1, leased): the scheduler never picks it up.
	const [delivery] = await db
		.insert(webhookDeliveries)
		.values({
			webhookId: id,
			event: 'test',
			key,
			body,
			attempts: 1,
			nextAttemptAt: new Date(Date.now() + LEASE_MS)
		})
		.returning();
	const result = await attempt(delivery, hook, { retry: false });
	await prune(id);
	return result;
}

/**
 * One scheduler pass (`server/webhook-scheduler.ts`, also right after Settings changes): while
 * the `webhooks` lab is on, queue each enabled webhook's due reviews once, then send every
 * pending delivery whose time has come. Returns how many attempts were made.
 */
export async function runWebhooks(now = new Date()): Promise<number> {
	if (!(await getLabs()).includes('webhooks')) return 0;
	const timeZone = serverTimeZone();
	const today = todayISO(timeZone, now);
	const hooks = await db.select().from(webhooks).where(eq(webhooks.enabled, true));
	if (hooks.length === 0) return 0;

	for (const hook of hooks) {
		const due = dueReviews(today, todayISO(timeZone, hook.createdAt), toWebhookEvents(hook.events));
		if (due.length === 0) continue;
		const known = await db
			.select({ key: webhookDeliveries.key })
			.from(webhookDeliveries)
			.where(
				and(
					eq(webhookDeliveries.webhookId, hook.id),
					inArray(
						webhookDeliveries.key,
						due.map((d) => d.key)
					)
				)
			);
		const missing = due.filter((d) => !known.some((k) => k.key === d.key));
		for (const review of missing) {
			const body = await buildReviewBody({ ...review, partial: false });
			await db
				.insert(webhookDeliveries)
				.values({ webhookId: hook.id, event: review.event, key: review.key, body })
				.onConflictDoNothing();
		}
		if (missing.length > 0) await prune(hook.id);
	}

	const pending = await db
		.select({ id: webhookDeliveries.id })
		.from(webhookDeliveries)
		.innerJoin(webhooks, eq(webhooks.id, webhookDeliveries.webhookId))
		.where(
			and(
				eq(webhookDeliveries.status, 'pending'),
				lte(webhookDeliveries.nextAttemptAt, new Date()),
				eq(webhooks.enabled, true)
			)
		)
		.orderBy(asc(webhookDeliveries.createdAt))
		.limit(20);
	let sent = 0;
	for (const { id } of pending) {
		// Claim: only one attempt at a time, however many passes run.
		const [claimed] = await db
			.update(webhookDeliveries)
			.set({
				attempts: sql`${webhookDeliveries.attempts} + 1`,
				nextAttemptAt: new Date(Date.now() + LEASE_MS)
			})
			.where(
				and(
					eq(webhookDeliveries.id, id),
					eq(webhookDeliveries.status, 'pending'),
					lte(webhookDeliveries.nextAttemptAt, new Date())
				)
			)
			.returning();
		if (!claimed) continue;
		const [hook] = await db.select().from(webhooks).where(eq(webhooks.id, claimed.webhookId));
		if (!hook) continue;
		await attempt(claimed, hook, { retry: true });
		sent++;
	}
	return sent;
}
