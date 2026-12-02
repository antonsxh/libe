/**
 * Pure rules of dragging a planned block in the Calendar's week grid (move it, or resize it
 * at its lower edge): snapping, clamping to the day and picking the day under the pointer.
 * The pointer plumbing is `#lib/block-drag-gesture.ts`; the server still validates the span
 * (`validateBlockSpan`).
 */
import { DAY_END_MIN, type TimedBlock } from '#lib/timeline.ts';

/** Dragged times snap to this grid (minutes) — like a click on an empty slot. */
export const DRAG_STEP_MIN = 15;

export type BlockDragMode = 'move' | 'resize';

/**
 * The span of block `from` after dragging it `deltaMin` minutes down (negative: up).
 *
 * Less than half a step changes nothing (a block at 10:05 stays there); beyond that the
 * dragged edge lands on the step grid. Moving keeps the length and stays inside
 * `minStart`‥24:00 (`minStart`: the grid's first minute — a block already above it may stay).
 * Resizing keeps the start; the block stays at least one step long (or its own length when it
 * was shorter than that) and ends by 24:00.
 */
export function dragSpan(
	from: TimedBlock,
	mode: BlockDragMode,
	deltaMin: number,
	{ minStart = 0, step = DRAG_STEP_MIN } = {}
): TimedBlock {
	const unchanged = { startMin: from.startMin, endMin: from.endMin };
	if (!Number.isFinite(deltaMin) || Math.round(Math.abs(deltaMin) / step) === 0) return unchanged;
	const snap = (min: number) => Math.round(min / step) * step;
	const length = from.endMin - from.startMin;
	if (mode === 'resize') {
		const shortest = from.startMin + Math.min(step, length);
		const endMin = Math.min(DAY_END_MIN, Math.max(shortest, snap(from.endMin + deltaMin)));
		return { startMin: from.startMin, endMin };
	}
	const first = Math.max(0, Math.min(minStart, from.startMin));
	const startMin = Math.min(DAY_END_MIN - length, Math.max(first, snap(from.startMin + deltaMin)));
	return { startMin, endMin: startMin + length };
}

/**
 * Index of the day column at horizontal position `x`: the one containing it, else the nearest.
 * Columns without width (hidden: the phone day view shows one) never match; -1 without any.
 */
export function columnAt(x: number, columns: ReadonlyArray<{ left: number; right: number }>) {
	let best = -1;
	let distance = Infinity;
	columns.forEach((c, i) => {
		if (c.right <= c.left) return;
		const d = x < c.left ? c.left - x : x >= c.right ? x - c.right : -1;
		if (d < distance) {
			best = i;
			distance = d;
		}
	});
	return best;
}
