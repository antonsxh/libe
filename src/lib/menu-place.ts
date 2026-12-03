/**
 * Placement of a `Menu` popover (`position: fixed`) next to its trigger, inside the part of
 * the screen the user can actually see: the visual viewport (iOS keeps the layout viewport
 * when the keyboard is up, and a scrolled visual viewport is offset) minus the safe-area insets
 * (status bar / Dynamic Island, home indicator) and a small margin.
 *
 * Order of preference: below the anchor if the whole menu fits, else above it if it fits there,
 * else shifted over the anchor so the whole menu is still visible, else (taller than the visible
 * area) pinned to its top with the height capped — the menu then scrolls inside.
 */

export type Rect = { top: number; bottom: number; left: number; right: number };
export type MenuPlacement = { top: number; left: number; maxHeight: number; maxWidth: number };

export const MENU_EDGE = 8;

/**
 * The area a menu may use, in layout-viewport (client) coordinates: what is visible on screen
 * (`visualViewport`, falling back to the window), without the safe-area insets, `edge` inset.
 */
export function visibleBounds(
	viewport: { offsetTop: number; offsetLeft: number; width: number; height: number },
	insets: { top: number; right: number; bottom: number; left: number },
	edge = MENU_EDGE
): Rect {
	return {
		top: viewport.offsetTop + insets.top + edge,
		bottom: viewport.offsetTop + viewport.height - insets.bottom - edge,
		left: viewport.offsetLeft + insets.left + edge,
		right: viewport.offsetLeft + viewport.width - insets.right - edge
	};
}

/**
 * Where to put a menu of `size` (its full content size) for an `anchor` rect, `gap` px away,
 * inside `bounds` (see `visibleBounds`). Right-aligned with the anchor, left-aligned when that
 * would run off the left edge, always shifted inside the bounds.
 */
export function placeMenu(
	anchor: Rect,
	size: { width: number; height: number },
	bounds: Rect,
	gap: number
): MenuPlacement {
	const maxWidth = Math.max(0, bounds.right - bounds.left);
	const w = Math.min(size.width, maxWidth);
	let left = anchor.right - w;
	if (left < bounds.left) left = anchor.left;
	left = Math.max(bounds.left, Math.min(left, bounds.right - w));

	const room = Math.max(0, bounds.bottom - bounds.top);
	const h = size.height;
	const below = bounds.bottom - (anchor.bottom + gap);
	const above = anchor.top - gap - bounds.top;
	let top: number;
	if (h <= below) top = anchor.bottom + gap;
	else if (h <= above) top = anchor.top - gap - h;
	else if (h <= room) {
		// Fits on screen, but on neither side: overlap the anchor, from the roomier side.
		top = below >= above ? bounds.bottom - h : bounds.top;
	} else top = bounds.top;
	return { top, left, maxHeight: Math.max(0, bounds.bottom - top), maxWidth };
}
