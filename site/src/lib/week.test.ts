import { describe, expect, test } from 'bun:test';
import { de } from '../i18n/de.ts';
import { en } from '../i18n/en.ts';
import { FROM, QUESTS, SCALE, SESSIONS, TO, hoursBefore, questHours } from './week.ts';

describe('the sample week', () => {
	test('adds up to what the copy says', () => {
		for (const t of [en, de]) {
			expect(t.week.tasks).toHaveLength(SESSIONS.length);
			expect(t.week.quests).toHaveLength(QUESTS.length);
			expect(t.week.days).toHaveLength(7);
			const total = SESSIONS.reduce((sum, s) => sum + s.hours, 0);
			expect(t.week.caption).toContain(` ${total} `);
			QUESTS.forEach((q, i) => {
				const hours = t.week.hours(questHours(q.id)).replace(' h', '');
				expect(t.week.alt).toMatch(
					new RegExp(`${t.week.quests[i]} ${hours} (of|von) ${q.budget}\\b`)
				);
			});
		}
	});

	test('no session leaves the grid, its row or overlaps another', () => {
		SESSIONS.forEach((s, i) => {
			expect(s.start).toBeGreaterThanOrEqual(FROM);
			expect(s.start + s.hours).toBeLessThanOrEqual(TO);
			expect(hoursBefore(i) + s.hours).toBeLessThanOrEqual(SCALE);
			for (const o of SESSIONS.slice(i + 1).filter((o) => o.day === s.day))
				expect(o.start >= s.start + s.hours || s.start >= o.start + o.hours).toBe(true);
		});
	});
});
