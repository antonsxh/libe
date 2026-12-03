import { describe, expect, test } from 'bun:test';
import { MENU_EDGE, placeMenu, visibleBounds } from './menu-place.ts';

// An iPhone-sized screen: 390×844, status bar 59 px, home indicator 34 px.
const phone = visibleBounds(
	{ offsetTop: 0, offsetLeft: 0, width: 390, height: 844 },
	{ top: 59, right: 0, bottom: 34, left: 0 }
);
const trigger = (top: number, right = 370) => ({
	top,
	bottom: top + 28,
	left: right - 28,
	right
});

describe('visibleBounds', () => {
	test('the visual viewport minus the safe-area insets and the edge', () => {
		expect(phone).toEqual({
			top: 59 + MENU_EDGE,
			bottom: 844 - 34 - MENU_EDGE,
			left: MENU_EDGE,
			right: 390 - MENU_EDGE
		});
	});
	test('follows a shrunk, scrolled visual viewport (keyboard up)', () => {
		const b = visibleBounds(
			{ offsetTop: 300, offsetLeft: 0, width: 390, height: 400 },
			{ top: 0, right: 0, bottom: 0, left: 0 }
		);
		expect(b.top).toBe(300 + MENU_EDGE);
		expect(b.bottom).toBe(700 - MENU_EDGE);
	});
});

describe('placeMenu', () => {
	test('below the trigger, right-aligned, when it fits', () => {
		const p = placeMenu(trigger(100), { width: 240, height: 300 }, phone, 4);
		expect(p.top).toBe(132);
		expect(p.left).toBe(370 - 240);
		expect(p.top + 300).toBeLessThanOrEqual(phone.bottom);
	});
	test('above the trigger when only that side has room', () => {
		const p = placeMenu(trigger(700), { width: 240, height: 300 }, phone, 4);
		expect(p.top).toBe(700 - 4 - 300);
	});
	test('fits on neither side: shifted over the trigger, fully visible, never under the status bar', () => {
		// The owner's case: an 11-item menu (≈ 515 px) for a task in the middle of the screen.
		const p = placeMenu(trigger(494), { width: 240, height: 515 }, phone, 4);
		expect(p.top).toBeGreaterThanOrEqual(phone.top);
		expect(p.top + 515).toBeLessThanOrEqual(phone.bottom);
		expect(p.maxHeight).toBeGreaterThanOrEqual(515);
	});
	test('taller than the screen: pinned to the top, capped (it scrolls inside)', () => {
		const p = placeMenu(trigger(300), { width: 240, height: 2000 }, phone, 4);
		expect(p.top).toBe(phone.top);
		expect(p.maxHeight).toBe(phone.bottom - phone.top);
	});
	test('never wider than the screen, shifted inside horizontally', () => {
		const wide = placeMenu(trigger(100, 60), { width: 500, height: 100 }, phone, 4);
		expect(wide.left).toBe(phone.left);
		expect(wide.maxWidth).toBe(phone.right - phone.left);
		const leftEdge = placeMenu(trigger(100, 40), { width: 200, height: 100 }, phone, 4);
		expect(leftEdge.left).toBe(12); // left-aligned with the trigger
	});
});
