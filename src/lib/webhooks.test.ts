import { describe, expect, test } from 'bun:test';
import {
	MAX_ATTEMPTS,
	PAYLOAD_SCHEMA,
	RETRY_DELAYS_MS,
	buildReviewPayload,
	defaultWebhookName,
	dueReviews,
	maskWebhookUrl,
	parseWebhookEvents,
	parseWebhookName,
	parseWebhookUrl,
	retryDelay,
	type ReviewInput
} from './webhooks.ts';

describe('parseWebhookUrl', () => {
	const strict = { allowInsecure: false };
	test('https with path and query, the fragment dropped', () => {
		expect(parseWebhookUrl(' https://t3.example.com/api/hooks/a/b?x=1#frag ', strict)).toEqual({
			ok: true,
			value: 'https://t3.example.com/api/hooks/a/b?x=1'
		});
	});
	test('plain http only when insecure URLs are allowed', () => {
		expect(parseWebhookUrl('http://100.64.0.2:3773/api/hooks/a/b', strict)).toEqual({
			ok: false,
			error: 'webhookUrlInsecure'
		});
		expect(parseWebhookUrl('http://127.0.0.1:3773/x', { allowInsecure: true }).ok).toBe(true);
	});
	test('rejects empty, other schemes, credentials and junk', () => {
		expect(parseWebhookUrl('  ', strict)).toEqual({ ok: false, error: 'webhookUrlRequired' });
		expect(parseWebhookUrl('ftp://x.example/', strict).ok).toBe(false);
		expect(parseWebhookUrl('https://user:pw@x.example/', strict).ok).toBe(false);
		expect(parseWebhookUrl('not a url', strict).ok).toBe(false);
		expect(parseWebhookUrl(42, strict).ok).toBe(false);
		expect(parseWebhookUrl(`https://x.example/${'a'.repeat(2050)}`, strict).ok).toBe(false);
	});
});

test('parseWebhookName trims, collapses spaces and caps the length', () => {
	expect(parseWebhookName('  T3   Code ')).toEqual({ ok: true, value: 'T3 Code' });
	expect(parseWebhookName('')).toEqual({ ok: false, error: 'webhookNameRequired' });
	expect(parseWebhookName('x'.repeat(61))).toEqual({ ok: false, error: 'webhookNameTooLong' });
});

test('parseWebhookEvents: known events, at least one, in canonical order', () => {
	expect(parseWebhookEvents(['weekly_review', 'daily_review', 'daily_review'])).toEqual({
		ok: true,
		value: ['daily_review', 'weekly_review']
	});
	expect(parseWebhookEvents([])).toEqual({ ok: false, error: 'webhookEventsRequired' });
	expect(parseWebhookEvents(['test'])).toEqual({ ok: false, error: 'webhookEventsInvalid' });
});

test('defaultWebhookName and maskWebhookUrl never show the path (it may hold a token)', () => {
	expect(defaultWebhookName('https://t3.example.com/api/hooks/a/secret')).toBe('t3.example.com');
	expect(maskWebhookUrl('https://t3.example.com/api/hooks/a/secret')).toBe(
		'https://t3.example.com/…'
	);
	expect(maskWebhookUrl('https://t3.example.com/')).toBe('https://t3.example.com');
	expect(maskWebhookUrl('https://t3.example.com/?token=x')).toBe('https://t3.example.com/…');
});

describe('dueReviews', () => {
	const both = ['daily_review', 'weekly_review'] as const;
	test('yesterday and last Monday–Sunday for an old webhook', () => {
		// 2026-12-02 is a Wednesday.
		expect(dueReviews('2026-12-02', '2026-01-01', both)).toEqual([
			{
				event: 'daily_review',
				key: 'daily_review:2026-12-01',
				from: '2026-12-01',
				to: '2026-12-01'
			},
			{
				event: 'weekly_review',
				key: 'weekly_review:2026-11-23',
				from: '2026-11-23',
				to: '2026-11-29'
			}
		]);
	});
	test('a webhook created during a period gets that period; one created after it does not', () => {
		expect(dueReviews('2026-12-02', '2026-12-01', both).map((d) => d.key)).toEqual([
			'daily_review:2026-12-01'
		]);
		expect(dueReviews('2026-12-02', '2026-12-02', both)).toEqual([]);
		// Created on the Sunday that ends last week: that week is still due on Monday.
		expect(dueReviews('2026-11-30', '2026-11-29', ['weekly_review'])).toEqual([
			{
				event: 'weekly_review',
				key: 'weekly_review:2026-11-23',
				from: '2026-11-23',
				to: '2026-11-29'
			}
		]);
	});
	test('only the subscribed events', () => {
		expect(dueReviews('2026-12-02', '2026-01-01', ['weekly_review']).map((d) => d.event)).toEqual([
			'weekly_review'
		]);
	});
});

test('retryDelay: network errors, 408/409/425/429 and 5xx retry with backoff, others fail', () => {
	expect(retryDelay(1, 0)).toBe(RETRY_DELAYS_MS[0]);
	expect(retryDelay(2, 503)).toBe(RETRY_DELAYS_MS[1]);
	expect(retryDelay(1, 429)).toBe(RETRY_DELAYS_MS[0]);
	expect(retryDelay(1, 409)).toBe(RETRY_DELAYS_MS[0]);
	expect(retryDelay(1, 404)).toBeNull();
	expect(retryDelay(1, 401)).toBeNull();
	expect(retryDelay(1, 302)).toBeNull();
	expect(retryDelay(MAX_ATTEMPTS - 1, 500)).toBe(RETRY_DELAYS_MS.at(-1)!);
	expect(retryDelay(MAX_ATTEMPTS, 500)).toBeNull();
});

describe('buildReviewPayload', () => {
	const at = (iso: string) => new Date(iso);
	const base: ReviewInput = {
		event: 'weekly_review',
		key: 'weekly_review:2026-11-23',
		generatedAt: at('2026-11-30T00:01:00Z'),
		timeZone: 'Europe/Berlin',
		from: '2026-11-23',
		to: '2026-11-29',
		partial: false,
		dailyGoalMin: 60,
		// Saturday + Sunday are rest days (bits 5 and 6).
		restMask: 0b110_0000,
		sessions: [
			// 90 min on Monday for task a (quest q1), 30 min wall minus 10 min pause on Tuesday.
			{
				taskId: 'a',
				questId: 'q1',
				day: '2026-11-23',
				startedAt: at('2026-11-23T08:00:00Z'),
				endedAt: at('2026-11-23T09:30:00Z'),
				pausedMs: 0,
				durationMin: null
			},
			{
				taskId: 'b',
				questId: null,
				day: '2026-11-24',
				startedAt: at('2026-11-24T08:00:00Z'),
				endedAt: at('2026-11-24T08:30:00Z'),
				pausedMs: 600_000,
				durationMin: null
			},
			// A manual log without an end uses its duration.
			{
				taskId: 'a',
				questId: 'q1',
				day: '2026-11-28',
				startedAt: at('2026-11-28T08:00:00Z'),
				endedAt: null,
				pausedMs: 0,
				durationMin: 45
			}
		],
		tasks: [
			{
				id: 'a',
				title: 'Write chapter',
				questId: 'q1',
				questName: 'Thesis',
				day: '2026-11-23',
				durationMin: 120,
				doneAt: at('2026-11-23T10:00:00Z')
			},
			{
				id: 'b',
				title: 'Groceries',
				questId: null,
				questName: null,
				day: '2026-11-24',
				durationMin: null,
				doneAt: null
			}
		],
		overdue: [
			{
				id: 'b',
				title: 'Groceries',
				questId: null,
				questName: null,
				day: '2026-11-24',
				durationMin: null,
				doneAt: null
			}
		],
		quests: [
			{ id: 'q1', name: 'Thesis', icon: '📚', weeklyBudgetH: 10, closed: false },
			{ id: 'q2', name: 'Guitar', icon: '🎸', weeklyBudgetH: 2, closed: false },
			{ id: 'q3', name: 'Old', icon: '✨', weeklyBudgetH: 5, closed: true },
			{ id: 'q4', name: 'Idle', icon: '✨', weeklyBudgetH: null, closed: false }
		],
		streak: { current: 3, longest: 9 }
	};

	test('totals, days, quests and tasks of a week', () => {
		const p = buildReviewPayload(base);
		expect(p.schema).toBe(PAYLOAD_SCHEMA);
		expect(p.deliveryId).toBe('weekly_review:2026-11-23');
		expect(p.period).toEqual({
			kind: 'week',
			from: '2026-11-23',
			to: '2026-11-29',
			timeZone: 'Europe/Berlin',
			partial: false
		});
		expect(p.goal).toEqual({ dailyMin: 60, restDays: ['sat', 'sun'] });
		expect(p.totals).toEqual({
			loggedMin: 155,
			questMin: 135,
			otherMin: 20,
			plannedMin: 120,
			tasksPlanned: 2,
			tasksDone: 1,
			tasksOpen: 1,
			overdue: 1,
			goalDays: { reached: 1, of: 5 }
		});
		expect(p.days).toHaveLength(7);
		expect(p.days[0]).toEqual({
			day: '2026-11-23',
			weekday: 'mon',
			restDay: false,
			loggedMin: 90,
			goalReached: true,
			tasksDone: 1,
			tasksOpen: 0
		});
		expect(p.days[5]).toMatchObject({
			weekday: 'sat',
			restDay: true,
			loggedMin: 45,
			goalReached: false
		});
		// Quests with time, tasks or an open budget; most time first; closed ones without activity dropped.
		expect(p.quests.map((q) => [q.name, q.loggedMin, q.weeklyBudgetMin])).toEqual([
			['Thesis', 135, 600],
			['Guitar', 0, 120]
		]);
		expect(p.other).toEqual({ loggedMin: 20, tasksDone: 0, tasksOpen: 1 });
		expect(p.tasks[0]).toEqual({
			title: 'Write chapter',
			quest: 'Thesis',
			day: '2026-11-23',
			plannedMin: 120,
			loggedMin: 135,
			done: true
		});
		expect(p.overdue).toEqual([
			{
				title: 'Groceries',
				quest: null,
				day: '2026-11-24',
				plannedMin: null,
				loggedMin: 20,
				done: false
			}
		]);
		expect(p.truncated).toEqual({ tasks: 0, overdue: 0 });
		expect(p.streak).toEqual({ current: 3, longest: 9 });
	});

	test('a day without a goal has no goal judgement', () => {
		const p = buildReviewPayload({
			...base,
			event: 'daily_review',
			key: 'daily_review:2026-11-23',
			to: '2026-11-23',
			dailyGoalMin: null
		});
		expect(p.period.kind).toBe('day');
		expect(p.days).toHaveLength(1);
		expect(p.days[0].goalReached).toBeNull();
		expect(p.totals.goalDays).toBeNull();
		expect(p.totals.loggedMin).toBe(155); // sessions are the caller's selection
	});

	test('long task lists are cut and counted', () => {
		const many = Array.from({ length: 205 }, (_, i) => ({ ...base.tasks[1], id: `t${i}` }));
		const p = buildReviewPayload({ ...base, tasks: many });
		expect(p.tasks).toHaveLength(200);
		expect(p.truncated.tasks).toBe(5);
		expect(p.totals.tasksPlanned).toBe(205);
	});
});
