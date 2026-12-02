/**
 * The pointer plumbing of dragging a planned block (rules in `#lib/block-drag.ts`). A mouse
 * drags as soon as it moves a few px; a finger or pen has to press and hold first, so
 * scrolling and the phone day swipe that start on a block stay what they are. Pressing on a
 * `[data-resize]` child resizes instead of moving. A tap or click stays a click (the block's
 * dialog — the tap and keyboard equivalent of every drag); Escape cancels a drag.
 */
import type { BlockDragMode } from './block-drag.ts';
import { swallowClick } from './swipe-gesture.ts';

/** A mouse drags after this many px. */
const MOUSE_START_PX = 4;
/** A finger has to hold still this long to pick the block up… */
const HOLD_MS = 350;
/** …moving less than this (below the swipe's lock distance, `LOCK_PX`). */
const HOLD_SLOP_PX = 8;

export interface DragPoint {
	x: number;
	y: number;
}

export interface BlockDragHandlers {
	/** May a gesture start now (e.g. not while a move is being saved)? */
	canStart: () => boolean;
	/** The block was picked up at `from`. */
	onStart: (mode: BlockDragMode, from: DragPoint, node: HTMLElement) => void;
	onMove: (to: DragPoint) => void;
	/** Let go: `commit` is false when the drag was cancelled. */
	onEnd: (commit: boolean) => void;
}

/** An attachment (`{@attach blockDrag({...})}`) that reports drags of a block. */
export function blockDrag(h: BlockDragHandlers) {
	return (node: HTMLElement) => {
		let g: {
			id: number;
			from: DragPoint;
			mode: BlockDragMode;
			touch: boolean;
			state: 'pending' | 'dragging' | 'cancelled';
			hold?: ReturnType<typeof setTimeout>;
		} | null = null;

		function pick() {
			if (!g) return;
			g.state = 'dragging';
			node.setPointerCapture(g.id);
			window.addEventListener('keydown', key, true);
			h.onStart(g.mode, g.from, node);
		}

		function drop() {
			clearTimeout(g?.hold);
			window.removeEventListener('keydown', key, true);
			g = null;
		}

		function down(e: PointerEvent) {
			if (g?.state === 'dragging') return;
			drop();
			if (!e.isPrimary || e.button !== 0 || !h.canStart()) return;
			const resize = (e.target as Element).closest('[data-resize]') !== null;
			const touch = e.pointerType !== 'mouse';
			g = {
				id: e.pointerId,
				from: { x: e.clientX, y: e.clientY },
				mode: resize ? 'resize' : 'move',
				touch,
				state: 'pending'
			};
			if (touch) g.hold = setTimeout(pick, HOLD_MS);
			// A quick mouse leaves a short block before the drag starts: keep its moves.
			else node.setPointerCapture(e.pointerId);
		}

		function move(e: PointerEvent) {
			if (!g || e.pointerId !== g.id) return;
			if (g.state === 'pending') {
				const far = Math.hypot(e.clientX - g.from.x, e.clientY - g.from.y);
				if (g.touch) {
					if (far >= HOLD_SLOP_PX) drop(); // a scroll or a swipe
					return;
				}
				if (far < MOUSE_START_PX) return;
				pick();
			}
			// The block has the pointer: no day swipe underneath.
			e.preventDefault();
			e.stopPropagation();
			if (g?.state === 'dragging') h.onMove({ x: e.clientX, y: e.clientY });
		}

		function end(e: PointerEvent, commit: boolean) {
			if (!g || e.pointerId !== g.id) return;
			const { state } = g;
			drop();
			if (state === 'pending') return; // a tap or click
			if (e.type === 'pointerup') swallowClick();
			if (state === 'dragging') h.onEnd(commit);
		}
		const up = (e: PointerEvent) => end(e, true);
		const cancel = (e: PointerEvent) => end(e, false);
		/* Only the block's own capture counts: a child handing its touch capture over bubbles here. */
		const lost = (e: PointerEvent) => e.target === node && cancel(e);

		function key(e: KeyboardEvent) {
			if (e.key !== 'Escape' || g?.state !== 'dragging') return;
			e.preventDefault();
			g.state = 'cancelled';
			h.onEnd(false);
		}

		/* A finger that picked the block up moves it instead of scrolling. */
		function touchmove(e: TouchEvent) {
			if (g && g.state !== 'pending' && e.cancelable) e.preventDefault();
		}
		/* A long press must not open the browser's context menu. */
		function contextmenu(e: Event) {
			if (g?.touch) e.preventDefault();
		}

		node.addEventListener('pointerdown', down);
		node.addEventListener('pointermove', move);
		node.addEventListener('pointerup', up);
		node.addEventListener('pointercancel', cancel);
		node.addEventListener('lostpointercapture', lost);
		node.addEventListener('touchmove', touchmove, { passive: false });
		node.addEventListener('contextmenu', contextmenu);
		return () => {
			if (g && g.state === 'dragging') h.onEnd(false);
			drop();
			node.removeEventListener('pointerdown', down);
			node.removeEventListener('pointermove', move);
			node.removeEventListener('pointerup', up);
			node.removeEventListener('pointercancel', cancel);
			node.removeEventListener('lostpointercapture', lost);
			node.removeEventListener('touchmove', touchmove);
			node.removeEventListener('contextmenu', contextmenu);
		};
	};
}
