/**
 * Real touch input (Chromium touch events over CDP): the browser pans itself where
 * `touch-action` lets it, everything else reaches the page as touch and pointer events.
 */
import type { Locator, Page } from '@playwright/test';

/** Let running animations (strip pill, day slide, sheet) settle before measuring positions. */
export async function settle(page: Page): Promise<void> {
	await page.evaluate(() =>
		Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))
	);
}

/** Put a finger on the middle of `from` (or `at`, offsets inside its box). */
export async function touch(page: Page, from: Locator, at?: { x: number; y: number }) {
	await from.scrollIntoViewIfNeeded();
	await settle(page);
	const box = (await from.boundingBox())!;
	const x = box.x + (at?.x ?? box.width / 2);
	const y = box.y + (at?.y ?? box.height / 2);
	const cdp = await page.context().newCDPSession(page);
	const point = (px: number, py: number) => [{ x: Math.round(px), y: Math.round(py), id: 1 }];
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(x, y) });
	return {
		/** Move to (dx, dy) from the start, in small steps. */
		async drag(dx: number, dy: number, steps = 15) {
			for (let i = 1; i <= steps; i++) {
				await cdp.send('Input.dispatchTouchEvent', {
					type: 'touchMove',
					touchPoints: point(x + (dx * i) / steps, y + (dy * i) / steps)
				});
			}
		},
		async end() {
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
			await cdp.detach();
		}
	};
}

/** A touch drag without holding still first (a scroll or a swipe). */
export async function touchDrag(page: Page, from: Locator, dx: number, dy: number): Promise<void> {
	const finger = await touch(page, from);
	await finger.drag(dx, dy);
	await finger.end();
}

/**
 * Safari's focus model for taps (call before the first `goto`): a tapped button never takes the
 * focus — the focused field loses it to nothing — and iOS delivers the blur and the click only
 * after the finger has lifted, in a later task. Chromium focuses the button at once, which hides
 * bugs that only Safari users see (e.g. the add row folding away under its own quest picker).
 */
export async function safariTapFocus(page: Page): Promise<void> {
	await page.addInitScript(() => {
		document.addEventListener(
			'mousedown',
			(e) => {
				if (e.isTrusted && (e.target as Element).closest?.('button')) e.preventDefault();
			},
			true
		);
		document.addEventListener(
			'click',
			(e) => {
				const button = (e.target as Element).closest?.('button');
				if (!button || !e.isTrusted) return;
				e.preventDefault();
				e.stopImmediatePropagation();
				setTimeout(() => {
					(document.activeElement as HTMLElement | null)?.blur();
					setTimeout(() => button.click());
				}, 30);
			},
			true
		);
	});
}
