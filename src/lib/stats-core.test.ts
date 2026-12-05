import { describe, expect, test } from 'bun:test';
import {
	aggregateQuestStats,
	dayWeekMinutes,
	hoursWindowStart,
	loggedMinutesByDay,
	loggedMsByTask,
	sessionMinutes,
	type SessionRow
} from './stats-core.ts';
import { todayISO } from './dates.ts';

const d = (iso: string) => new Date(iso);

function row(partial: Partial<SessionRow> & Pick<SessionRow, 'startedAt'>): SessionRow {
	return {
		questId: 'q1',
		endedAt: null,
		pausedMs: 0,
		durationMin: null,
		...partial
	};
}

/** Reference "today": Wed 2026-11-18 → week Mon 11-16 … Sun 11-22, quarter starts 2026-10-01. */
const TODAY = '2026-11-18';

describe('sessionMinutes', () => {
	test('uses wall time minus pauses when ended_at is set', () => {
		expect(
			sessionMinutes(
				row({
					startedAt: d('2026-11-18T09:00:00Z'),
					endedAt: d('2026-11-18T10:30:00Z'),
					pausedMs: 5 * 60_000
				})
			)
		).toBe(85);
	});

	test('falls back to duration_min when ended_at is missing', () => {
		expect(sessionMinutes(row({ startedAt: d('2026-11-18T09:00:00Z'), durationMin: 25 }))).toBe(25);
	});

	test('falls back to duration_min when wall time is not positive', () => {
		expect(
			sessionMinutes(
				row({
					startedAt: d('2026-11-18T10:00:00Z'),
					endedAt: d('2026-11-18T10:00:00Z'),
					durationMin: 10
				})
			)
		).toBe(10);
	});

	test('is 0 when nothing is known', () => {
		expect(sessionMinutes(row({ startedAt: d('2026-11-18T10:00:00Z') }))).toBe(0);
	});
});

describe('aggregateQuestStats', () => {
	test('buckets the current week and sparkline weeks (oldest → newest)', () => {
		const rows = [
			// Current week (Mon 11-16): 2h on Mon + 1h on Wed.
			row({ startedAt: d('2026-11-16T08:00:00Z'), endedAt: d('2026-11-16T10:00:00Z') }),
			row({ startedAt: d('2026-11-18T09:00:00Z'), endedAt: d('2026-11-18T10:00:00Z') }),
			// Last week: 3h (sparkline slot weeks-2).
			row({ startedAt: d('2026-11-11T09:00:00Z'), endedAt: d('2026-11-11T12:00:00Z') }),
			// 8 weeks ago (Mon 09-28): first sparkline slot.
			row({ startedAt: d('2026-09-28T09:00:00Z'), endedAt: d('2026-09-28T10:00:00Z') }),
			// 9 weeks ago (Mon 09-21): outside the 8-week window.
			row({ startedAt: d('2026-09-21T09:00:00Z'), endedAt: d('2026-09-21T12:00:00Z') })
		];
		const { byQuest, quarterTotalH } = aggregateQuestStats(rows, { today: TODAY, timeZone: 'UTC' });
		const q1 = byQuest.get('q1')!;
		expect(q1.weekH).toBeCloseTo(3);
		expect(q1.weeklyH).toHaveLength(8);
		expect(q1.weeklyH[0]).toBeCloseTo(1); // 09-28
		expect(q1.weeklyH[6]).toBeCloseTo(3); // 11-09 week
		expect(q1.weeklyH[7]).toBeCloseTo(3); // current week
		// 09-21 and 09-28 are in Q3 → excluded from quarter sums.
		expect(quarterTotalH).toBeCloseTo(6);
		expect(q1.quarterH).toBeCloseTo(6);
	});

	test('quarter boundary (Oct 1) is respected, session day comes from started_at', () => {
		const rows = [
			// Starts Sun 23:50, ends after midnight → still attributed to 09-30 (Q3).
			row({ startedAt: d('2026-09-30T23:50:00Z'), endedAt: d('2026-10-01T01:00:00Z') }),
			row({ startedAt: d('2026-10-01T00:10:00Z'), endedAt: d('2026-10-01T02:10:00Z') })
		];
		const { quarterTotalH } = aggregateQuestStats(rows, { today: TODAY, timeZone: 'UTC' });
		expect(quarterTotalH).toBeCloseTo(2);
	});

	test('sessions of "other" tasks only count towards the quarter total', () => {
		const rows = [
			row({
				questId: null,
				startedAt: d('2026-11-17T09:00:00Z'),
				endedAt: d('2026-11-17T10:00:00Z')
			})
		];
		const { byQuest, quarterTotalH } = aggregateQuestStats(rows, { today: TODAY, timeZone: 'UTC' });
		expect(byQuest.size).toBe(0);
		expect(quarterTotalH).toBeCloseTo(1);
	});

	test('several quests are bucketed separately; zero-minute sessions are ignored', () => {
		const rows = [
			row({
				questId: 'a',
				startedAt: d('2026-11-18T09:00:00Z'),
				endedAt: d('2026-11-18T09:30:00Z')
			}),
			row({ questId: 'b', startedAt: d('2026-11-18T09:00:00Z'), durationMin: 45 }),
			row({ questId: 'c', startedAt: d('2026-11-18T09:00:00Z') })
		];
		const { byQuest } = aggregateQuestStats(rows, { today: TODAY, timeZone: 'UTC' });
		expect([...byQuest.keys()]).toEqual(['a', 'b']);
		expect(byQuest.get('a')!.weekH).toBeCloseTo(0.5);
		expect(byQuest.get('b')!.weekH).toBeCloseTo(0.75);
	});

	test('empty rows produce no quests and a zero total', () => {
		const { byQuest, quarterTotalH } = aggregateQuestStats([], { today: TODAY, timeZone: 'UTC' });
		expect(byQuest.size).toBe(0);
		expect(quarterTotalH).toBe(0);
	});
});

describe('hoursWindowStart', () => {
	test('the earlier of the quarter start and the first sparkline week', () => {
		// Late in the quarter (Sat 2026-12-05, week 10): the quarter start (Oct 1) is
		// earlier than the oldest sparkline Monday (Oct 12) — the gap weeks still feed
		// the quarter sums, so the bound must not cut at the sparkline alone.
		expect(hoursWindowStart('2026-12-05')).toBe('2026-10-01');
		// Early in the quarter (Mon 2026-10-05, week 1): the oldest sparkline Monday
		// (Aug 17) is earlier than the quarter start (Oct 1) — those weeks feed the
		// sparkline, so the bound must not cut at the quarter alone.
		expect(hoursWindowStart('2026-10-05')).toBe('2026-08-17');
		// A custom week count moves the sparkline edge (Fri 2026-10-02).
		expect(hoursWindowStart('2026-10-02', 1)).toBe('2026-09-28');
		expect(hoursWindowStart('2026-10-02', 8)).toBe('2026-08-10');
	});

	test('bounding rows at the window does not change the aggregate (late quarter)', () => {
		const today = '2026-12-05';
		const since = hoursWindowStart(today);
		const rows = [
			// Exactly at the quarter start (Thu Oct 1, 00:00): counts for the quarter.
			row({ startedAt: d('2026-10-01T00:00:00Z'), endedAt: d('2026-10-01T01:00:00Z') }),
			// A gap week before the oldest sparkline Monday (Oct 12): quarter only.
			row({ startedAt: d('2026-10-05T09:00:00Z'), endedAt: d('2026-10-05T10:00:00Z') }),
			// The current week (Mon Nov 30).
			row({ startedAt: d('2026-11-30T09:00:00Z'), endedAt: d('2026-11-30T10:30:00Z') }),
			// Before everything (Aug 1): feeds no field.
			row({ startedAt: d('2026-08-01T09:00:00Z'), endedAt: d('2026-08-01T10:00:00Z') })
		];
		const opts = { today, timeZone: 'UTC' };
		const full = aggregateQuestStats(rows, opts);
		const kept = rows.filter((r) => todayISO('UTC', r.startedAt) >= since);
		expect(aggregateQuestStats(kept, opts)).toEqual(full);
		const q = full.byQuest.get('q1')!;
		expect(q.quarterH).toBeCloseTo(3.5); // 60 + 60 + 90 min
		expect(q.weekH).toBeCloseTo(1.5);
		expect(q.weeklyH).toEqual([0, 0, 0, 0, 0, 0, 0, 1.5]);
		expect(full.quarterTotalH).toBeCloseTo(3.5);
	});

	test('bounding rows at the window does not change the aggregate (early quarter)', () => {
		const today = '2026-10-05';
		const since = hoursWindowStart(today);
		const rows = [
			// Exactly at the oldest sparkline Monday (Aug 17, 00:00): the first slot.
			row({ startedAt: d('2026-08-17T00:00:00Z'), endedAt: d('2026-08-17T01:00:00Z') }),
			// Starts before the bound (Sun Aug 16): feeds no field.
			row({ startedAt: d('2026-08-16T23:59:00Z'), endedAt: d('2026-08-17T00:30:00Z') })
		];
		const opts = { today, timeZone: 'UTC' };
		const full = aggregateQuestStats(rows, opts);
		const kept = rows.filter((r) => todayISO('UTC', r.startedAt) >= since);
		expect(aggregateQuestStats(kept, opts)).toEqual(full);
		const q = full.byQuest.get('q1')!;
		expect(q.weeklyH).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
		expect(q.quarterH).toBe(0); // Q3 days, before Oct 1
		expect(full.quarterTotalH).toBe(0);
	});
});

describe('dayWeekMinutes', () => {
	const row = (
		startedAt: Date,
		endedAt: Date | null = null,
		durationMin: number | null = null
	) => ({
		startedAt,
		endedAt,
		pausedMs: 0,
		durationMin
	});

	test('totals today and the Mon–Sun week around it', () => {
		const rows = [
			// Today: 90 min wall time.
			row(d('2026-11-18T09:00:00Z'), d('2026-11-18T10:30:00Z'), null),
			// Earlier this week (Mon): 2h, plus a fallback-duration session: 30 min.
			row(d('2026-11-16T08:00:00Z'), d('2026-11-16T10:00:00Z')),
			row(d('2026-11-17T18:00:00Z'), null, 30),
			// Last Sunday (previous week) and next Monday: outside the week.
			row(d('2026-11-15T09:00:00Z'), d('2026-11-15T11:00:00Z')),
			row(d('2026-11-23T09:00:00Z'), d('2026-11-23T11:00:00Z'))
		];
		const { todayMin, weekMin } = dayWeekMinutes(rows, { today: TODAY, timeZone: 'UTC' });
		expect(todayMin).toBeCloseTo(90);
		expect(weekMin).toBeCloseTo(90 + 120 + 30);
	});

	test('session day follows started_at in the given timezone', () => {
		// 00:30Z on the 19th is still the 18th in New York (UTC-5).
		const rows = [row(d('2026-11-19T00:30:00Z'), d('2026-11-19T01:30:00Z'))];
		const ny = dayWeekMinutes(rows, { today: '2026-11-18', timeZone: 'America/New_York' });
		expect(ny.todayMin).toBeCloseTo(60);
		const utc = dayWeekMinutes(rows, { today: '2026-11-18', timeZone: 'UTC' });
		expect(utc.todayMin).toBe(0);
	});

	test('empty rows give zeroes', () => {
		expect(dayWeekMinutes([], { today: TODAY, timeZone: 'UTC' })).toEqual({
			todayMin: 0,
			weekMin: 0
		});
	});
});

describe('loggedMinutesByDay', () => {
	const row = (
		startedAt: Date,
		endedAt: Date | null,
		durationMin: number | null = null,
		pausedMs = 0
	) => ({
		startedAt,
		endedAt,
		pausedMs,
		durationMin
	});

	test('buckets by the day of started_at with the dayWeekMinutes rule', () => {
		const rows = [
			row(d('2026-11-18T09:00:00Z'), d('2026-11-18T10:30:00Z'), null, 30 * 60_000),
			row(d('2026-11-18T22:00:00Z'), d('2026-11-19T02:00:00Z')), // spans midnight: all on the 18th
			row(d('2026-11-17T18:00:00Z'), null, 30),
			row(d('2026-11-16T08:00:00Z'), d('2026-11-16T08:00:00Z')) // zero → absent
		];
		const map = loggedMinutesByDay(rows, 'UTC');
		expect(map.get('2026-11-18')).toBeCloseTo(60 + 240);
		expect(map.get('2026-11-17')).toBeCloseTo(30);
		expect(map.has('2026-11-16')).toBe(false);
		// Each day equals dayWeekMinutes' "today" for that day.
		for (const [day, min] of map)
			expect(dayWeekMinutes(rows, { today: day, timeZone: 'UTC' }).todayMin).toBeCloseTo(min);
	});

	test('DST: days follow the wall clock of the timezone', () => {
		// Europe/Berlin switches to summer time on 2026-03-29 (02:00 → 03:00).
		const rows = [
			// 23:30 local on Mar 28 (UTC+1) = 22:30Z.
			row(d('2026-03-28T22:30:00Z'), d('2026-03-28T23:30:00Z')),
			// 23:30 local on Mar 29 (UTC+2) = 21:30Z.
			row(d('2026-03-29T21:30:00Z'), d('2026-03-29T22:00:00Z')),
			// 00:15 local on Mar 30 (UTC+2) = 22:15Z on the 29th.
			row(d('2026-03-29T22:15:00Z'), d('2026-03-29T22:45:00Z'))
		];
		const map = loggedMinutesByDay(rows, 'Europe/Berlin');
		expect([...map.entries()]).toEqual([
			['2026-03-28', 60],
			['2026-03-29', 30],
			['2026-03-30', 30]
		]);
	});
});

describe('loggedMsByTask', () => {
	test('sums completed sessions per task across days; zero-minute sessions are ignored', () => {
		const ms = loggedMsByTask([
			{
				taskId: 't1',
				startedAt: d('2026-11-18T09:00:00Z'),
				endedAt: d('2026-11-18T09:45:00Z'),
				pausedMs: 0,
				durationMin: null
			},
			{
				taskId: 't1',
				startedAt: d('2026-11-16T09:00:00Z'),
				endedAt: null,
				pausedMs: 0,
				durationMin: 15
			},
			{
				taskId: 't2',
				startedAt: d('2026-11-18T10:00:00Z'),
				endedAt: d('2026-11-18T12:00:00Z'),
				pausedMs: 0,
				durationMin: null
			},
			{
				taskId: 't3',
				startedAt: d('2026-11-18T10:00:00Z'),
				endedAt: null,
				pausedMs: 0,
				durationMin: null
			}
		]);
		expect(ms.get('t1')).toBeCloseTo(60 * 60_000);
		expect(ms.get('t2')).toBeCloseTo(2 * 3_600_000);
		expect(ms.has('t3')).toBe(false);
	});
});
