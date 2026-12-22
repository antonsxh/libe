/**
 * The sample week on the home page (src/components/Week.astro): twelve sessions that lie on their day
 * and time, or end to end behind their quest. Titles and quest names are in the i18n files, in
 * the same order. `week.test.ts` holds the sums the copy names (19 hours, 11 of 10, …).
 */
export type Quest = 'red' | 'lime' | 'orange' | 'green';

export const QUESTS: { id: Quest; budget: number }[] = [
	{ id: 'red', budget: 10 },
	{ id: 'lime', budget: 4 },
	{ id: 'orange', budget: 3 },
	{ id: 'green', budget: 2 }
];

/** `day` 0 = Monday; `start` and `hours` in hours. */
export const SESSIONS: { quest: Quest; day: number; start: number; hours: number }[] = [
	{ quest: 'red', day: 0, start: 9, hours: 2 },
	{ quest: 'green', day: 0, start: 20, hours: 0.75 },
	{ quest: 'lime', day: 1, start: 7, hours: 0.75 },
	{ quest: 'red', day: 1, start: 18.5, hours: 2 },
	{ quest: 'orange', day: 2, start: 8, hours: 1.5 },
	{ quest: 'red', day: 2, start: 14, hours: 2 },
	{ quest: 'lime', day: 3, start: 7, hours: 1 },
	{ quest: 'green', day: 3, start: 19.5, hours: 0.75 },
	{ quest: 'red', day: 4, start: 10, hours: 2 },
	{ quest: 'red', day: 5, start: 11, hours: 3 },
	{ quest: 'lime', day: 6, start: 9, hours: 1.75 },
	{ quest: 'orange', day: 6, start: 16, hours: 1.5 }
];

/** The hours the grid shows. */
export const FROM = 6;
export const TO = 22;
/** Hours across the full width when the blocks lie behind their quests. */
export const SCALE = 12;

export const questHours = (quest: Quest): number =>
	SESSIONS.filter((s) => s.quest === quest).reduce((sum, s) => sum + s.hours, 0);

/** Hours of the same quest logged before session `i`: where its block starts in the quest's row. */
export const hoursBefore = (i: number): number =>
	SESSIONS.slice(0, i)
		.filter((s) => s.quest === SESSIONS[i]!.quest)
		.reduce((sum, s) => sum + s.hours, 0);
