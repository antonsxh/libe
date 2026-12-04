import { describe, expect, test } from 'bun:test';
import { actionWithQuery } from './action-url.ts';

describe('actionWithQuery', () => {
	test('no params → path + ?/name', () => {
		expect(actionWithQuery('/', '', 'add')).toBe('/?/add');
		expect(actionWithQuery('/plan', '?', 'add')).toBe('/plan?/add');
	});

	test('keeps the page params and appends the action', () => {
		expect(actionWithQuery('/plan', '?week=2026-11-23&hideDone=1', 'toggle')).toBe(
			'/plan?week=2026-11-23&hideDone=1&/toggle'
		);
		expect(actionWithQuery('/', '?q=a%2Cb', 'add')).toBe('/?q=a%2Cb&/add');
	});

	test('drops a previous action param (page rendered from a native POST)', () => {
		expect(actionWithQuery('/plan', '?week=2026-11-23&/add', 'moveUp')).toBe(
			'/plan?week=2026-11-23&/moveUp'
		);
		expect(actionWithQuery('/quests', '?/add', 'moveUp')).toBe('/quests?/moveUp');
	});

	test('targets the rendering route, not the document URL (history Back)', () => {
		// The action resolves to the given route whatever URL the document has meanwhile.
		const action = actionWithQuery('/quests/q-1', '', 'toggle');
		expect(new URL(action, 'https://libe.test/review?view=quarter').href).toBe(
			'https://libe.test/quests/q-1?/toggle'
		);
	});
});
