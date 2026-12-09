import { describe, expect, test } from 'bun:test';
import { LIST_PREVIEW, previewList, previewRuns } from './list-preview.ts';

describe('previewList', () => {
	const list = Array.from({ length: 20 }, (_, i) => i);

	test('a short list shows every row', () => {
		expect(previewList([1, 2, 3], false)).toEqual({ shown: [1, 2, 3], hidden: 0 });
	});

	test('a long list shows the first rows and counts the rest', () => {
		const { shown, hidden } = previewList(list, false);
		expect(shown).toEqual(list.slice(0, LIST_PREVIEW));
		expect(hidden).toBe(20 - LIST_PREVIEW);
	});

	test('expanded shows every row', () => {
		expect(previewList(list, true)).toEqual({ shown: list, hidden: 0 });
	});

	test('a kept row past the preview stays in its place', () => {
		expect(previewList(list, false, 3, (n) => n === 10)).toEqual({
			shown: [0, 1, 2, 10],
			hidden: 16
		});
	});
});

describe('previewRuns', () => {
	const rows = [
		...Array.from({ length: 5 }, (_, i) => ({ q: 'a', i })),
		...Array.from({ length: 2 }, (_, i) => ({ q: 'b', i })),
		...Array.from({ length: 4 }, (_, i) => ({ q: 'c', i }))
	];
	const groupOf = (r: { q: string }) => r.q;

	test('the first rows of each run, in list order', () => {
		const { shown, hidden } = previewRuns(rows, groupOf, false, 3);
		expect(shown.map((r) => `${r.q}${r.i}`)).toEqual([
			'a0',
			'a1',
			'a2',
			'b0',
			'b1',
			'c0',
			'c1',
			'c2'
		]);
		expect(hidden).toBe(3);
	});

	test('expanded or kept rows stay', () => {
		expect(previewRuns(rows, groupOf, true, 3).hidden).toBe(0);
		const kept = previewRuns(rows, groupOf, false, 3, (r) => r.q === 'a' && r.i === 4);
		expect(kept.shown.map((r) => `${r.q}${r.i}`)).toContain('a4');
		expect(kept.hidden).toBe(2);
	});
});
