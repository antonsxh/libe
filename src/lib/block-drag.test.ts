import { describe, expect, test } from 'bun:test';
import { columnAt, dragSpan } from './block-drag.ts';

const block = { startMin: 600, endMin: 660 };

describe('dragSpan: move', () => {
	test('snaps to quarter hours and keeps the length', () => {
		expect(dragSpan(block, 'move', 38)).toEqual({ startMin: 645, endMin: 705 });
		expect(dragSpan(block, 'move', -52)).toEqual({ startMin: 555, endMin: 615 });
	});

	test('a small wobble changes nothing, even off the grid', () => {
		const odd = { startMin: 605, endMin: 650 };
		expect(dragSpan(odd, 'move', 7)).toEqual(odd);
		expect(dragSpan(odd, 'move', -7)).toEqual(odd);
		expect(dragSpan(odd, 'move', 0)).toEqual(odd);
		expect(dragSpan(odd, 'move', 8)).toEqual({ startMin: 615, endMin: 660 });
	});

	test('stays inside the grid and the day', () => {
		expect(dragSpan(block, 'move', -2000, { minStart: 360 })).toEqual({
			startMin: 360,
			endMin: 420
		});
		expect(dragSpan(block, 'move', 2000)).toEqual({ startMin: 1380, endMin: 1440 });
		const late = { startMin: 1390, endMin: 1440 };
		expect(dragSpan(late, 'move', 60)).toEqual(late);
	});

	test('a block above the grid start is not pushed down by dragging it up', () => {
		const early = { startMin: 300, endMin: 330 };
		expect(dragSpan(early, 'move', -60, { minStart: 360 })).toEqual(early);
	});
});

describe('dragSpan: resize', () => {
	test('moves only the end, on the grid', () => {
		expect(dragSpan(block, 'resize', 40)).toEqual({ startMin: 600, endMin: 705 });
		expect(dragSpan(block, 'resize', -20)).toEqual({ startMin: 600, endMin: 645 });
	});

	test('keeps at least one step, ends by midnight', () => {
		expect(dragSpan(block, 'resize', -500)).toEqual({ startMin: 600, endMin: 615 });
		expect(dragSpan(block, 'resize', 5000)).toEqual({ startMin: 600, endMin: 1440 });
	});

	test('a block shorter than a step keeps at least its own length', () => {
		const short = { startMin: 600, endMin: 605 };
		expect(dragSpan(short, 'resize', -60)).toEqual(short);
		expect(dragSpan(short, 'resize', 20)).toEqual({ startMin: 600, endMin: 630 });
	});
});

describe('columnAt', () => {
	const columns = [
		{ left: 50, right: 150 },
		{ left: 150, right: 250 },
		{ left: 250, right: 350 }
	];
	test('the containing column, else the nearest', () => {
		expect(columnAt(60, columns)).toBe(0);
		expect(columnAt(150, columns)).toBe(1);
		expect(columnAt(-20, columns)).toBe(0);
		expect(columnAt(900, columns)).toBe(2);
	});

	test('hidden columns never match', () => {
		const phone = [{ left: 0, right: 0 }, columns[1], { left: 0, right: 0 }];
		expect(columnAt(5, phone)).toBe(1);
		expect(columnAt(5, [])).toBe(-1);
	});
});
