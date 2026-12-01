/**
 * Accountability webhooks (Settings → Labs, #48) — pure rules, client-safe. libe sends its
 * reviews as signed JSON to a URL, e.g. a T3 Code "On webhook" scheduled task whose agent
 * reviews the day or week and talks it through with you. Data access, signing and sending
 * live in `server/webhooks.ts`, the timing in `server/webhook-scheduler.ts`.
 *
 * Contract (documented in `docs/WEBHOOKS.md`):
 * - `POST`, `content-type: application/json`, body = {@link ReviewPayload} (`schema`
 *   {@link PAYLOAD_SCHEMA}).
 * - `x-libe-event`: the event; `x-libe-delivery-id`: stable per review and webhook (retries
 *   repeat it — a receiver's duplicate key); `x-libe-signature`: `sha256=` + hex HMAC-SHA256
 *   of the raw body with the webhook's secret.
 * - A 2xx answer delivers it; network errors, 408/409/425/429 and 5xx are retried
 *   ({@link retryDelay}), any other answer fails the delivery.
 */
import { addDays, startOfWeek, weekdayIndex, type ISODay } from '#lib/dates.ts';
import { isRestDay } from '#lib/streak.ts';
import { sessionMinutes, type LoggedRow } from '#lib/stats-core.ts';
import type { ErrorCode } from '#lib/i18n/index.ts';

export const WEBHOOK_NAME_MAX = 60;
export const WEBHOOK_URL_MAX = 2048;
/** At most this many webhooks. */
export const WEBHOOKS_MAX = 5;
/** Reviews a webhook can receive on a schedule. */
export const WEBHOOK_EVENTS = ['daily_review', 'weekly_review'] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
/** Everything a delivery can carry: the scheduled reviews and "Send test". */
export type DeliveryEvent = WebhookEvent | 'test';

export const PAYLOAD_SCHEMA = 'libe.review.v1';
export const HEADER_EVENT = 'x-libe-event';
export const HEADER_DELIVERY = 'x-libe-delivery-id';
export const HEADER_SIGNATURE = 'x-libe-signature';
export const SIGNATURE_PREFIX = 'sha256=';

/** Lists in a payload are cut to keep it small (T3 Code accepts up to 1 MiB). */
export const PAYLOAD_TASKS_MAX = 200;
export const PAYLOAD_OVERDUE_MAX = 100;

type Result<T> = { ok: true; value: T } | { ok: false; error: ErrorCode };

export function isWebhookEvent(value: unknown): value is WebhookEvent {
	return typeof value === 'string' && (WEBHOOK_EVENTS as readonly string[]).includes(value);
}

/* ── Validation ─────────────────────────────────────────────────────────── */

/**
 * A webhook URL as pasted: https only — plain http only when `allowInsecure` (the server's
 * `LIBE_WEBHOOK_ALLOW_PRIVATE`, for a receiver on the same machine or a private network).
 * No user:password part, at most {@link WEBHOOK_URL_MAX} characters, the fragment dropped;
 * the query stays (it may carry the receiver's token).
 */
export function parseWebhookUrl(raw: unknown, opts: { allowInsecure: boolean }): Result<string> {
	if (typeof raw !== 'string') return { ok: false, error: 'webhookUrlInvalid' };
	const value = raw.trim();
	if (!value) return { ok: false, error: 'webhookUrlRequired' };
	if (value.length > WEBHOOK_URL_MAX) return { ok: false, error: 'webhookUrlInvalid' };
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return { ok: false, error: 'webhookUrlInvalid' };
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:')
		return { ok: false, error: 'webhookUrlInvalid' };
	if (url.username || url.password || !url.hostname)
		return { ok: false, error: 'webhookUrlInvalid' };
	if (url.protocol === 'http:' && !opts.allowInsecure)
		return { ok: false, error: 'webhookUrlInsecure' };
	url.hash = '';
	return { ok: true, value: url.href };
}

/** A webhook's name: trimmed, 1‥{@link WEBHOOK_NAME_MAX} characters. */
export function parseWebhookName(raw: unknown): Result<string> {
	const value = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
	if (!value) return { ok: false, error: 'webhookNameRequired' };
	if ([...value].length > WEBHOOK_NAME_MAX) return { ok: false, error: 'webhookNameTooLong' };
	return { ok: true, value };
}

/** The checked events (at least one, only known ones), in {@link WEBHOOK_EVENTS} order. */
export function parseWebhookEvents(values: readonly unknown[]): Result<WebhookEvent[]> {
	if (values.some((v) => !isWebhookEvent(v))) return { ok: false, error: 'webhookEventsInvalid' };
	const set = new Set(values);
	const events = WEBHOOK_EVENTS.filter((e) => set.has(e));
	return events.length > 0
		? { ok: true, value: events }
		: { ok: false, error: 'webhookEventsRequired' };
}

/** The known events of a stored value. */
export function toWebhookEvents(raw: readonly unknown[] | null | undefined): WebhookEvent[] {
	const set = new Set(raw ?? []);
	return WEBHOOK_EVENTS.filter((e) => set.has(e));
}

/** The name a new webhook gets when none was typed: the URL's host. */
export function defaultWebhookName(url: string): string {
	return [...new URL(url).hostname].slice(0, WEBHOOK_NAME_MAX).join('');
}

/**
 * A webhook URL for a list row: the origin only (the path usually carries the receiver's
 * secret token) and `/…` when there is more.
 */
export function maskWebhookUrl(url: string): string {
	try {
		const u = new URL(url);
		return u.pathname === '/' && !u.search ? u.origin : `${u.origin}/…`;
	} catch {
		return '…';
	}
}

/* ── When reviews are due ───────────────────────────────────────────────── */

export interface DueReview {
	event: WebhookEvent;
	/** Delivery id, e.g. `daily_review:2026-11-30`. */
	key: string;
	from: ISODay;
	to: ISODay;
}

export function deliveryKey(event: DeliveryEvent, from: ISODay): string {
	return `${event}:${from}`;
}

/**
 * The latest finished period of each subscribed event on `today` (server `TZ`): yesterday
 * for `daily_review`, last Monday–Sunday for `weekly_review` — only if the webhook existed
 * before that period ended (`createdDay` ≤ its last day), so a new webhook doesn't start
 * with an old review. Older missed periods are never sent; the scheduler queues each key once.
 */
export function dueReviews(
	today: ISODay,
	createdDay: ISODay,
	events: readonly WebhookEvent[]
): DueReview[] {
	const out: DueReview[] = [];
	if (events.includes('daily_review')) {
		const day = addDays(today, -1);
		if (createdDay <= day)
			out.push({
				event: 'daily_review',
				key: deliveryKey('daily_review', day),
				from: day,
				to: day
			});
	}
	if (events.includes('weekly_review')) {
		const monday = addDays(startOfWeek(today), -7);
		const sunday = addDays(monday, 6);
		if (createdDay <= sunday)
			out.push({
				event: 'weekly_review',
				key: deliveryKey('weekly_review', monday),
				from: monday,
				to: sunday
			});
	}
	return out;
}

/* ── Retries ────────────────────────────────────────────────────────────── */

/** Waits after the 1st, 2nd … failed attempt; after the last one the delivery fails. */
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 3 * 60 * 60_000];
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;

/** Whether an answer (0 = no answer: network error, timeout) is worth another attempt. */
export function isRetryableStatus(status: number): boolean {
	return (
		status === 0 ||
		status === 408 ||
		status === 409 ||
		status === 425 ||
		status === 429 ||
		status >= 500
	);
}

/** Wait before the next attempt after `attempts` failed ones (null = give up). */
export function retryDelay(attempts: number, status: number): number | null {
	if (!isRetryableStatus(status) || attempts < 1 || attempts >= MAX_ATTEMPTS) return null;
	return RETRY_DELAYS_MS[attempts - 1];
}

/* ── The payload ────────────────────────────────────────────────────────── */

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

export interface ReviewQuestInput {
	id: string;
	name: string;
	icon: string;
	weeklyBudgetH: number | null;
	closed: boolean;
}

export interface ReviewTaskInput {
	id: string;
	title: string;
	questId: string | null;
	questName: string | null;
	day: ISODay | null;
	durationMin: number | null;
	doneAt: Date | null;
}

export interface ReviewInput {
	event: DeliveryEvent;
	key: string;
	generatedAt: Date;
	timeZone: string;
	from: ISODay;
	to: ISODay;
	/** The period is still running (a test of today so far). */
	partial: boolean;
	dailyGoalMin: number | null;
	restMask: number;
	/** Completed sessions started in the period (server `TZ`). */
	sessions: Array<LoggedRow & { taskId: string; questId: string | null; day: ISODay }>;
	/** Tasks planned in the period, in day and list order. */
	tasks: ReviewTaskInput[];
	/** Tasks overdue when the review was made. */
	overdue: ReviewTaskInput[];
	quests: ReviewQuestInput[];
	streak: { current: number; longest: number };
}

export interface PayloadTask {
	title: string;
	/** Quest name; null = Other. */
	quest: string | null;
	day: ISODay | null;
	plannedMin: number | null;
	loggedMin: number;
	done: boolean;
}

export interface ReviewPayload {
	schema: typeof PAYLOAD_SCHEMA;
	event: DeliveryEvent;
	deliveryId: string;
	generatedAt: string;
	period: { kind: 'day' | 'week'; from: ISODay; to: ISODay; timeZone: string; partial: boolean };
	goal: { dailyMin: number | null; restDays: string[] };
	totals: {
		loggedMin: number;
		questMin: number;
		otherMin: number;
		plannedMin: number;
		tasksPlanned: number;
		tasksDone: number;
		tasksOpen: number;
		overdue: number;
		/** Non-rest days that reached the goal / non-rest days (null without a goal). */
		goalDays: { reached: number; of: number } | null;
	};
	days: Array<{
		day: ISODay;
		weekday: (typeof WEEKDAYS)[number];
		restDay: boolean;
		loggedMin: number;
		goalReached: boolean | null;
		tasksDone: number;
		tasksOpen: number;
	}>;
	quests: Array<{
		name: string;
		icon: string;
		loggedMin: number;
		weeklyBudgetMin: number | null;
		tasksDone: number;
		tasksOpen: number;
	}>;
	other: { loggedMin: number; tasksDone: number; tasksOpen: number };
	tasks: PayloadTask[];
	overdue: PayloadTask[];
	/** Tasks left out of {@link tasks} / {@link overdue} because of the caps. */
	truncated: { tasks: number; overdue: number };
	streak: { current: number; longest: number };
}

const round = (min: number) => Math.round(min);

/** The review as the webhook receives it (minutes rounded to whole numbers). */
export function buildReviewPayload(input: ReviewInput): ReviewPayload {
	const days: ISODay[] = [];
	for (let d = input.from; d <= input.to; d = addDays(d, 1)) days.push(d);

	const byDay = new Map<ISODay, number>();
	const byQuest = new Map<string, number>();
	const byTask = new Map<string, number>();
	let otherMin = 0;
	for (const s of input.sessions) {
		const min = sessionMinutes(s);
		if (min <= 0) continue;
		byDay.set(s.day, (byDay.get(s.day) ?? 0) + min);
		byTask.set(s.taskId, (byTask.get(s.taskId) ?? 0) + min);
		if (s.questId) byQuest.set(s.questId, (byQuest.get(s.questId) ?? 0) + min);
		else otherMin += min;
	}
	const questMin = [...byQuest.values()].reduce((a, b) => a + b, 0);

	const toTask = (t: ReviewTaskInput): PayloadTask => ({
		title: t.title,
		quest: t.questName,
		day: t.day,
		plannedMin: t.durationMin,
		loggedMin: round(byTask.get(t.id) ?? 0),
		done: t.doneAt !== null
	});

	const goal = input.dailyGoalMin;
	const dayRows = days.map((day) => {
		const min = byDay.get(day) ?? 0;
		const planned = input.tasks.filter((t) => t.day === day);
		const done = planned.filter((t) => t.doneAt !== null).length;
		return {
			day,
			weekday: WEEKDAYS[weekdayIndex(day)],
			restDay: isRestDay(input.restMask, day),
			loggedMin: round(min),
			goalReached: goal === null ? null : min >= goal,
			tasksDone: done,
			tasksOpen: planned.length - done
		};
	});
	const workDays = dayRows.filter((d) => !d.restDay);
	const goalDays =
		goal === null
			? null
			: { reached: workDays.filter((d) => d.goalReached).length, of: workDays.length };

	const questTasks = (id: string | null) => input.tasks.filter((t) => t.questId === id);
	const quests = input.quests
		.filter(
			(q) =>
				(!q.closed && q.weeklyBudgetH !== null) || byQuest.has(q.id) || questTasks(q.id).length > 0
		)
		.map((q) => {
			const tasks = questTasks(q.id);
			const done = tasks.filter((t) => t.doneAt !== null).length;
			return {
				name: q.name,
				icon: q.icon,
				loggedMin: round(byQuest.get(q.id) ?? 0),
				weeklyBudgetMin: q.weeklyBudgetH === null || q.closed ? null : round(q.weeklyBudgetH * 60),
				tasksDone: done,
				tasksOpen: tasks.length - done
			};
		})
		.sort((a, b) => b.loggedMin - a.loggedMin);
	const otherTasks = questTasks(null);
	const otherDone = otherTasks.filter((t) => t.doneAt !== null).length;
	const tasksDone = input.tasks.filter((t) => t.doneAt !== null).length;

	return {
		schema: PAYLOAD_SCHEMA,
		event: input.event,
		deliveryId: input.key,
		generatedAt: input.generatedAt.toISOString(),
		period: {
			kind: input.from === input.to ? 'day' : 'week',
			from: input.from,
			to: input.to,
			timeZone: input.timeZone,
			partial: input.partial
		},
		goal: {
			dailyMin: goal,
			restDays: WEEKDAYS.filter((_, i) => (input.restMask >> i) & 1)
		},
		totals: {
			loggedMin: round(questMin + otherMin),
			questMin: round(questMin),
			otherMin: round(otherMin),
			plannedMin: input.tasks.reduce((sum, t) => sum + (t.durationMin ?? 0), 0),
			tasksPlanned: input.tasks.length,
			tasksDone,
			tasksOpen: input.tasks.length - tasksDone,
			overdue: input.overdue.length,
			goalDays
		},
		days: dayRows,
		quests,
		other: {
			loggedMin: round(otherMin),
			tasksDone: otherDone,
			tasksOpen: otherTasks.length - otherDone
		},
		tasks: input.tasks.slice(0, PAYLOAD_TASKS_MAX).map(toTask),
		overdue: input.overdue.slice(0, PAYLOAD_OVERDUE_MAX).map(toTask),
		truncated: {
			tasks: Math.max(0, input.tasks.length - PAYLOAD_TASKS_MAX),
			overdue: Math.max(0, input.overdue.length - PAYLOAD_OVERDUE_MAX)
		},
		streak: input.streak
	};
}
