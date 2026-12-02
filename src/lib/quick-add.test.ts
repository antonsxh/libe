import { describe, expect, test } from 'bun:test';
import { parseQuickAdd } from './quick-add.ts';

const quests = [{ name: 'Work' }, { name: 'Learn German' }];

describe('parseQuickAdd', () => {
	test('plain text is an Other task', () => {
		expect(parseQuickAdd('  Buy milk ', quests)).toEqual({ title: 'Buy milk', quest: null });
	});
	test('@name picks the quest by prefix, case-insensitive', () => {
		expect(parseQuickAdd('Write report @wo', quests)).toEqual({
			title: 'Write report',
			quest: quests[0]
		});
		expect(parseQuickAdd('Vocab @learn ger', quests).quest).toBe(quests[1]);
	});
	test('an exact name beats a longer quest that starts the same', () => {
		const both = [{ name: 'Workout' }, { name: 'Work' }];
		expect(parseQuickAdd('Report @work', both).quest).toBe(both[1]);
		expect(parseQuickAdd('Run @worko', both).quest).toBe(both[0]);
	});
	test('an unknown quest or an empty title keeps the text', () => {
		expect(parseQuickAdd('Call @nobody', quests)).toEqual({ title: 'Call @nobody', quest: null });
		expect(parseQuickAdd('@work', quests)).toEqual({ title: '@work', quest: null });
		expect(parseQuickAdd('mail @', quests)).toEqual({ title: 'mail @', quest: null });
	});
});
