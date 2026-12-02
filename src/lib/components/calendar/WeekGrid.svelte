<script lang="ts">
	import { untrack } from 'svelte';
	import { CircleCheck } from '@lucide/svelte';
	import { columnAt, dragSpan, type BlockDragMode } from '#lib/block-drag.ts';
	import { blockDrag, type DragPoint } from '#lib/block-drag-gesture.ts';
	import {
		feedWeek,
		gridStartHour,
		layoutDay,
		sessionSpanLabel,
		slotMinute,
		wallClock,
		wallMinutes,
		type CalendarDay,
		type CalendarSegment,
		type CalendarSession,
		type CalendarWeek,
		type FeedSegment
	} from '#lib/calendar.ts';
	import type { FeedEvent } from '#lib/calendar-feeds.ts';
	import { formatMinutes, todayISO } from '#lib/dates.ts';
	import { formatDurationMs } from '#lib/duration.ts';
	import { isPhoneViewport } from '#lib/motion.ts';
	import { questColorVar } from '#lib/quest-colors.ts';
	import { layoutBlocks } from '#lib/timeline.ts';
	import type { BlockWithTask } from '#lib/server/blocks.ts';
	import { useI18n } from '#lib/i18n/context.svelte.ts';

	type Props = {
		days: CalendarDay[];
		week: CalendarWeek;
		/** Planned blocks of the week (empty unless "Show plan" is on). */
		blocks: BlockWithTask[];
		/** Events of the subscribed calendars in this week (#46). */
		feedEvents?: FeedEvent[];
		timeZone: string;
		/** Server clock (ms), refreshed by the page. */
		now: number;
		onedit: (session: CalendarSession) => void;
		/** Empty slot clicked: day + minute-of-day (rounded down to 15 min). */
		onlog: (day: string, minute: number) => void;
		/** A subscribed calendar's event was tapped (its details). */
		onfeed?: (event: FeedEvent) => void;
		/** A planned block was clicked (edit / move / delete it). */
		onplanned?: (block: BlockWithTask) => void;
		/** A planned block was dragged to a new day / time / length; resolves once saved. */
		onreschedule?: (
			block: BlockWithTask,
			to: { day: string; startMin: number; endMin: number }
		) => Promise<void>;
		/**
		 * Phones (≤ 720px): the one day shown full width (day view); the other columns are
		 * hidden by CSS, so the grid renders the same on the server and needs no JS to switch.
		 */
		selected?: string;
	};
	let {
		days,
		week,
		blocks,
		feedEvents = [],
		timeZone,
		now,
		onedit,
		onlog,
		onfeed,
		onplanned,
		onreschedule,
		selected
	}: Props = $props();
	const t = useI18n();

	/** Must match `--cal-hour` (px per hour) — click positions are converted with it. */
	const HOUR_PX = 50;
	/** Vertical padding above the first hour line (room for its label). */
	const PAD_PX = 10;
	/** Entries are drawn at least this many minutes tall (one line of text). */
	const MIN_DRAWN_MIN = 20;
	/** Entries drawn at least this tall also show their time span. */
	const TALL_MIN = 42;

	/**
	 * Logged sessions and the subscribed calendars' events share each day's overlap lanes
	 * (side by side like Apple Calendar); all-day events sit in the day's header.
	 */
	type GridItem = { key: string; startMin: number; endMin: number } & (
		{ kind: 'session'; seg: CalendarSegment } | { kind: 'feed'; seg: FeedSegment }
	);
	const feeds = $derived(
		feedWeek(
			feedEvents,
			days.map((d) => d.day),
			timeZone
		)
	);
	const items = $derived(
		days.map((_, i): GridItem[] =>
			[
				...week.segments[i].map((seg) => ({
					kind: 'session' as const,
					key: seg.key,
					startMin: seg.startMin,
					endMin: seg.endMin,
					seg
				})),
				...feeds.segments[i].map((seg) => ({
					kind: 'feed' as const,
					key: seg.key,
					startMin: seg.startMin,
					endMin: seg.endMin,
					seg
				}))
			].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin)
		)
	);

	const startHour = $derived(
		gridStartHour([...items.flat().map((s) => s.startMin), ...blocks.map((b) => b.startMin)])
	);
	const hours = $derived(24 - startHour);
	const placed = $derived(items.map((list) => layoutDay(list, MIN_DRAWN_MIN)));
	const planned = $derived(days.map((d) => layoutBlocks(blocks.filter((b) => b.day === d.day))));
	/** Does an entry of day `i`, drawn from `top` to `bottom`, lie over a planned block? */
	const coversPlan = (i: number, { top, bottom }: { top: number; bottom: number }) =>
		planned[i].some((p) => top < p.block.endMin && bottom > p.block.startMin);

	const nowDay = $derived(todayISO(timeZone, new Date(now)));
	const nowMin = $derived(wallMinutes(now, timeZone));
	const showNow = $derived(days.some((d) => d.day === nowDay) && nowMin >= startHour * 60);

	const colorOf = (s: CalendarSession) => questColorVar(s.questColor ?? 'slate');

	function slotClick(e: MouseEvent, d: CalendarDay) {
		// Keyboard activation (detail 0) has no pointer position: 30 min before now on
		// today, else 9:00.
		if (e.detail === 0) {
			const fallback = d.day === nowDay ? Math.max(0, Math.floor((nowMin - 30) / 15) * 15) : 540;
			onlog(d.day, fallback);
			return;
		}
		const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
		onlog(d.day, slotMinute(e.clientY - rect.top - PAD_PX, HOUR_PX, startHour));
	}

	/* ── Dragging a planned block: move it (also to another day) or resize it ── */

	/** The block being dragged and where it would land; kept while the move is saved. */
	let dragged = $state<{
		block: BlockWithTask;
		day: string;
		startMin: number;
		endMin: number;
		saving: boolean;
	} | null>(null);
	/** Dragging this close (px) to the grid's edge scrolls it, up to this many px per frame. */
	const EDGE_PX = 36;
	const EDGE_SPEED = 9;
	let pointer: DragPoint = { x: 0, y: 0 };
	/** Where the drag began: the pointer's height inside the block's day column. */
	let grab: { mode: BlockDragMode; column: HTMLElement; offset: number } | null = null;
	let frame = 0;

	const heightIn = (el: HTMLElement, y: number) => y - el.getBoundingClientRect().top;

	function follow() {
		if (!dragged || !grab || !scroller) return;
		const { block } = dragged;
		const delta = ((heightIn(grab.column, pointer.y) - grab.offset) / HOUR_PX) * 60;
		const span = dragSpan(block, grab.mode, delta, { minStart: startHour * 60 });
		let day = block.day;
		if (grab.mode === 'move') {
			const columns = [...scroller.querySelectorAll<HTMLElement>('.col')];
			const i = columnAt(
				pointer.x,
				columns.map((c) => c.getBoundingClientRect())
			);
			day = columns[i]?.dataset.day ?? day;
		}
		Object.assign(dragged, span, { day });
	}

	function edgeScroll() {
		const el = scroller;
		if (!el || !grab) return;
		const box = el.getBoundingClientRect();
		const head = el.querySelector<HTMLElement>('.corner')?.offsetHeight ?? 0;
		const gutter = el.querySelector<HTMLElement>('.corner')?.offsetWidth ?? 0;
		const speed = (before: number, after: number) =>
			before < EDGE_PX
				? -EDGE_SPEED * Math.min(1, 1 - before / EDGE_PX)
				: after < EDGE_PX
					? EDGE_SPEED * Math.min(1, 1 - after / EDGE_PX)
					: 0;
		const dy = speed(pointer.y - box.top - head, box.bottom - pointer.y);
		const dx = speed(pointer.x - box.left - gutter, box.right - pointer.x);
		const { scrollTop, scrollLeft } = el;
		if (dy) el.scrollTop += dy;
		if (dx) el.scrollLeft += dx;
		if (el.scrollTop !== scrollTop || el.scrollLeft !== scrollLeft) follow();
		frame = requestAnimationFrame(edgeScroll);
	}

	/** Until the pointer has moved, standing near an edge must not scroll. */
	let scrolling = false;

	async function release(commit: boolean) {
		cancelAnimationFrame(frame);
		scrolling = false;
		grab = null;
		const d = dragged;
		if (!d) return;
		const moved =
			d.day !== d.block.day || d.startMin !== d.block.startMin || d.endMin !== d.block.endMin;
		if (!commit || !moved || !onreschedule) {
			dragged = null;
			return;
		}
		d.saving = true;
		try {
			await onreschedule(d.block, { day: d.day, startMin: d.startMin, endMin: d.endMin });
		} finally {
			dragged = null;
		}
	}

	const draggable = (block: BlockWithTask) =>
		blockDrag({
			canStart: () => !!onreschedule && !dragged,
			onStart: (mode, from, node) => {
				const column = node.closest<HTMLElement>('.col');
				if (!column) return;
				pointer = from;
				grab = { mode, column, offset: heightIn(column, from.y) };
				dragged = {
					block,
					day: block.day,
					startMin: block.startMin,
					endMin: block.endMin,
					saving: false
				};
			},
			onMove: (to) => {
				pointer = to;
				follow();
				if (!scrolling) {
					scrolling = true;
					frame = requestAnimationFrame(edgeScroll);
				}
			},
			onEnd: (commit) => void release(commit)
		});

	/**
	 * Scroll target once per shown week: ~1 h before now in the current week, else the first
	 * entry. Phones (day view): once per shown day — now on today, else that day's first
	 * entry, else 8:00.
	 */
	let scroller = $state<HTMLDivElement | undefined>();
	const scrollKey = $derived(`${days[0]?.day ?? ''}|${selected ?? ''}`);
	$effect(() => {
		void scrollKey;
		const el = scroller;
		if (!el) return;
		untrack(() => {
			const i = days.findIndex((d) => d.day === selected);
			const dayView = i >= 0 && isPhoneViewport();
			const segs = dayView ? items[i] : items.flat();
			const nowHere = dayView ? selected === nowDay && showNow : showNow;
			const first = Math.min(...segs.map((s) => s.startMin));
			const target = nowHere ? nowMin - 60 : Number.isFinite(first) ? first - 30 : 8 * 60;
			el.scrollTop = Math.max(0, ((target - startHour * 60) * HOUR_PX) / 60);
		});
	});
</script>

<div
	class="cal card"
	class:day-view={!!selected}
	role="group"
	aria-label={t.calendar.grid}
	bind:this={scroller}
	onscroll={() => grab && follow()}
	style:--days={days.length}
	style:--start={startHour * 60}
	style:--hours={hours}
	style:--pad={`${PAD_PX}px`}
>
	<div class="grid">
		<div class="corner" aria-hidden="true"></div>
		{#each days as d, i (d.day)}
			<div
				class="head"
				class:today={d.isToday}
				class:sel={d.day === selected}
				style:grid-column={i + 2}
			>
				<span class="wd">{d.weekday} <span class="num tabular">{d.dayNum}</span></span>
				<span class="total tabular" data-testid="day-total">
					{formatDurationMs(week.dayMs[i], t.intl)}
				</span>
				{#if feeds.allDay[i].length > 0}
					<span class="alldays">
						{#each feeds.allDay[i] as ev (ev.key)}
							<button
								type="button"
								class="allday event feed"
								style:--q={questColorVar(ev.color)}
								data-feed-event={ev.key}
								aria-label={t.calendar.feed.aria(
									ev.title || t.calendar.feed.untitled,
									t.calendar.feed.allDay,
									ev.calendar
								)}
								title="{ev.title || t.calendar.feed.untitled} · {ev.calendar}"
								onclick={() => onfeed?.(ev)}
							>
								{ev.title || t.calendar.feed.untitled}
							</button>
						{/each}
					</span>
				{/if}
			</div>
		{/each}

		<div class="gutter" aria-hidden="true">
			{#each { length: hours } as _, h (h)}
				<span class="hour tabular" style:--h={h}>{startHour + h}:00</span>
			{/each}
		</div>

		{#each days as d, i (d.day)}
			<div
				class="col"
				class:today={d.isToday}
				class:sel={d.day === selected}
				data-day={d.day}
				style:grid-column={i + 2}
			>
				<button
					type="button"
					class="slot"
					aria-label={t.calendar.logTimeOn(d.label)}
					onclick={(e) => slotClick(e, d)}
				></button>

				{#each planned[i] as p (p.block.id)}
					<!-- A logged block over the plan's start hides its text (it would peek out below). -->
					{@const covered = placed[i].some(
						(e) => e.top <= p.block.startMin && e.bottom > p.block.startMin
					)}
					<button
						type="button"
						class="plan event planned"
						class:dragged={dragged?.block.id === p.block.id}
						{@attach draggable(p.block)}
						style:--q={questColorVar(p.block.questColor ?? 'slate')}
						style:--t={p.block.startMin}
						style:--b={p.block.endMin}
						style:--col={p.column}
						style:--cols={p.columns}
						title={t.calendar.planned(p.block.taskTitle)}
						data-planned-block={p.block.id}
						aria-label={t.home.editBlockAria(
							p.block.taskTitle,
							formatMinutes(p.block.startMin),
							formatMinutes(p.block.endMin)
						)}
						onclick={() => onplanned?.(p.block)}
					>
						{#if !covered}<span class="plan-title">{p.block.taskTitle}</span>{/if}
						{#if !covered && p.block.endMin - p.block.startMin >= TALL_MIN}
							<span class="plan-time tabular">
								{formatMinutes(p.block.startMin)} – {formatMinutes(p.block.endMin)}
							</span>
						{/if}
						{#if onreschedule}<span class="resize" data-resize aria-hidden="true"></span>{/if}
					</button>
				{/each}

				{#if dragged?.day === d.day}
					<div
						class="plan event planned ghost"
						style:--q={questColorVar(dragged.block.questColor ?? 'slate')}
						style:--t={dragged.startMin}
						style:--b={dragged.endMin}
						style:--col="0"
						style:--cols="1"
						data-drag-preview
						aria-hidden="true"
					>
						<span class="plan-time tabular">
							{formatMinutes(dragged.startMin)} – {formatMinutes(dragged.endMin)}
						</span>
						<span class="plan-title">{dragged.block.taskTitle}</span>
					</div>
				{/if}

				{#each placed[i] as p (p.item.key)}
					{@const tall = p.bottom - p.top >= TALL_MIN}
					{#if p.item.kind === 'feed'}
						{@const ev = p.item.seg.event}
						{@const title = ev.title || t.calendar.feed.untitled}
						{@const span = sessionSpanLabel(
							{ startedAt: ev.start, endedAt: Math.max(ev.end, ev.start + 60_000) },
							timeZone,
							t.intl
						)}
						<button
							type="button"
							class="entry event feed"
							class:tall
							class:over-plan={coversPlan(i, p)}
							data-feed-event={ev.key}
							style:--q={questColorVar(ev.color)}
							style:--t={p.top}
							style:--b={p.bottom}
							style:--col={p.column}
							style:--cols={p.columns}
							aria-label={t.calendar.feed.aria(title, span, ev.calendar)}
							title="{title} · {span}{ev.location ? ` · ${ev.location}` : ''} · {ev.calendar}"
							onclick={() => onfeed?.(ev)}
						>
							<span class="title">{title}</span>
							{#if tall}<span class="time tabular">{span}</span>{/if}
							{#if tall && ev.location && p.bottom - p.top >= TALL_MIN * 1.5}
								<span class="time">{ev.location}</span>
							{/if}
						</button>
					{:else}
						{@const s = p.item.seg.session}
						{@const span = sessionSpanLabel(s, timeZone, t.intl)}
						{#if s.active}
							<a
								class="entry event active"
								class:tall
								class:over-plan={coversPlan(i, p)}
								class:paused={s.paused}
								href="/focus"
								data-session={s.id}
								style:--q={colorOf(s)}
								style:--t={p.top}
								style:--b={p.bottom}
								style:--col={p.column}
								style:--cols={p.columns}
								aria-label={t.calendar.activeAria(
									!!s.paused,
									s.taskTitle,
									wallClock(s.startedAt, timeZone)
								)}
							>
								<span class="title"><span class="rec" aria-hidden="true"></span>{s.taskTitle}</span>
								{#if tall}
									<span class="time tabular">
										{wallClock(s.startedAt, timeZone)} – {s.paused
											? t.calendar.paused
											: t.calendar.now}
									</span>
								{/if}
							</a>
						{:else}
							<button
								type="button"
								class="entry event"
								class:tall
								class:over-plan={coversPlan(i, p)}
								data-session={s.id}
								style:--q={colorOf(s)}
								style:--t={p.top}
								style:--b={p.bottom}
								style:--col={p.column}
								style:--cols={p.columns}
								aria-label={t.calendar.editAria(s.taskTitle, span)}
								title="{s.taskTitle} · {span}"
								onclick={() => onedit(s)}
							>
								<span class="title">{s.taskTitle}</span>
								{#if tall}<span class="time tabular">{span}</span>{/if}
								{#if s.taskDone}
									<span class="done" aria-label={t.calendar.done}><CircleCheck size={11} /></span>
								{/if}
							</button>
						{/if}
					{/if}
				{/each}
			</div>
		{/each}

		{#if showNow}
			<div class="now-layer" class:elsewhere={!!selected && selected !== nowDay} aria-hidden="true">
				<div class="now" style:--now={nowMin} title={formatMinutes(Math.floor(nowMin))}>
					<span class="now-dot"></span>
				</div>
			</div>
		{/if}
	</div>
</div>

<style>
	.cal {
		position: relative;
		height: max(420px, calc(100dvh - var(--nav-h) - 230px));
		overflow: auto;
		border-radius: var(--radius-xl);
		overscroll-behavior: contain;
		scrollbar-color: var(--border-strong) transparent;
	}
	.grid {
		display: grid;
		grid-template-columns: var(--cal-gutter) repeat(var(--days), minmax(var(--cal-col-min), 1fr));
		grid-template-rows: auto calc(var(--pad) + var(--hours) * var(--cal-hour) + var(--space-2));
		min-width: calc(var(--cal-gutter) + var(--days) * var(--cal-col-min));
	}

	/* ── Sticky header row + hour gutter ───────────────────── */
	.corner,
	.head {
		position: sticky;
		top: 0;
		grid-row: 1;
		background: var(--surface);
		border-bottom: 1px solid var(--border);
	}
	.corner {
		left: 0;
		grid-column: 1;
		z-index: 5;
	}
	.head {
		z-index: 4;
		display: grid;
		justify-items: center;
		gap: 2px;
		padding: var(--space-3) var(--space-2) var(--space-2);
		border-left: 1px solid var(--border);
	}
	.wd {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		min-height: var(--cal-today-num);
		font-size: var(--fs-md);
		font-weight: var(--fw-medium);
		color: var(--text-2);
		white-space: nowrap;
	}
	.num {
		color: var(--text-faint);
		font-weight: var(--fw-regular);
	}
	.head.today .wd {
		color: var(--text);
	}
	/* Today's date: a filled accent circle with white digits (Apple Calendar). */
	.head.today .num {
		display: inline-grid;
		place-items: center;
		min-width: var(--cal-today-num);
		height: var(--cal-today-num);
		padding: 0 var(--space-1);
		border-radius: var(--radius-pill);
		background: var(--accent);
		color: var(--accent-ink);
		font-weight: var(--fw-semibold);
	}
	.total {
		font-size: var(--fs-xs);
		color: var(--text-faint);
		white-space: nowrap;
	}
	.head.today .total {
		color: var(--text-muted);
	}

	.gutter {
		position: sticky;
		left: 0;
		z-index: 3;
		grid-row: 2;
		grid-column: 1;
		background: var(--surface);
	}
	.hour {
		position: absolute;
		right: var(--space-2);
		top: calc(var(--pad) + var(--h) * var(--cal-hour));
		transform: translateY(-50%);
		font-size: var(--fs-xs);
		color: var(--text-faint);
	}

	/* ── Day columns ───────────────────────────────────────── */
	.col {
		position: relative;
		grid-row: 2;
		border-left: 1px solid var(--border);
		background-image: linear-gradient(to bottom, var(--grid-line) 1px, transparent 1px);
		background-size: 100% var(--cal-hour);
		background-position: 0 var(--pad);
		background-repeat: repeat-y;
		min-width: 0;
	}
	.col.today {
		background-color: var(--today-col-tint);
	}
	.slot {
		position: absolute;
		inset: 0;
		width: 100%;
		border: none;
		background: transparent;
		cursor: copy;
		z-index: 0;
	}
	.slot:hover {
		background: color-mix(in srgb, var(--text) 2%, transparent);
	}
	/*
	 * No touch press scale here: the tapped time is read from the slot's rect, and a whole
	 * day column shrinking under the finger moved it by ~20 px (13:22 became 13:00).
	 */
	.slot:active {
		scale: none;
		filter: none;
		background: color-mix(in srgb, var(--text) 4%, transparent);
	}

	/* Shared placement: --t/--b = drawn range (minutes of day), --col/--cols = overlap lane. */
	.entry,
	.plan {
		position: absolute;
		top: calc(var(--pad) + (var(--t) - var(--start)) * var(--cal-hour) / 60 + 1px);
		height: calc((var(--b) - var(--t)) * var(--cal-hour) / 60 - 2px);
		left: calc(var(--col) * 100% / var(--cols) + 2px);
		width: calc(100% / var(--cols) - 4px);
	}

	/* Over a planned block an entry leaves a strip free at the right, so the plan under it
	   stays visible and can be tapped. */
	.entry.over-plan {
		--peek: 18px;
		left: calc(var(--col) * (100% - var(--peek)) / var(--cols) + 2px);
		width: calc((100% - var(--peek)) / var(--cols) - 4px);
	}
	@media (pointer: coarse) {
		.entry.over-plan {
			--peek: 28px;
		}
	}

	/* A planned block (plan overlay, `.event.planned`): only outlined — dashed. */
	.plan {
		z-index: 1;
		display: flex;
		flex-direction: column;
		padding: 2px var(--space-2);
		overflow: hidden;
		text-align: left;
		color: var(--text);
		cursor: pointer;
	}
	/* Drag to move, the lower edge to resize; a long press must not select its text. */
	button.plan {
		-webkit-touch-callout: none;
		-webkit-user-select: none;
		user-select: none;
	}
	.resize {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: min(var(--cal-resize-h), 45%);
		/* Above the button's touch hit area (global.css), which would swallow the press. */
		z-index: 1;
		cursor: ns-resize;
	}
	/* The grip shows where to pull. */
	.resize::after {
		content: '';
		position: absolute;
		left: 50%;
		bottom: 2px;
		width: var(--cal-grip-w);
		height: 2px;
		margin-left: calc(var(--cal-grip-w) / -2);
		border-radius: var(--radius-pill);
		background: var(--q);
		opacity: 0;
	}
	.plan:hover .resize::after {
		opacity: 1;
	}
	@media (pointer: coarse) {
		.resize {
			height: min(var(--cal-resize-h-touch), 45%);
		}
		.resize::after {
			opacity: 1;
		}
	}
	.plan.dragged {
		opacity: 0.4;
		cursor: grabbing;
	}
	/* Where the dragged block would land, lifted above the entries. */
	.plan.ghost {
		z-index: 3;
		background: color-mix(in srgb, var(--q) var(--event-tint), var(--surface));
		box-shadow: var(--shadow-float);
		pointer-events: none;
	}

	.plan-title,
	.plan-time {
		display: block;
		font-size: var(--fs-xs);
		line-height: 1.3;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.plan-title {
		color: var(--text-2);
	}
	.plan-time {
		color: var(--text-muted);
	}

	/* A logged block (`.event`): a soft fill in the quest colour with its colour edge. */
	.entry {
		z-index: 2;
		display: flex;
		flex-direction: column;
		justify-content: center;
		min-width: 0;
		padding: 0 var(--space-2);
		overflow: hidden;
		text-align: left;
		color: var(--text);
		cursor: pointer;
		transition: filter var(--dur) var(--ease);
	}
	.entry.tall {
		justify-content: flex-start;
		padding-top: var(--space-1);
	}
	.entry:hover {
		filter: brightness(1.2);
		z-index: 3;
	}
	.entry:focus-visible {
		z-index: 3;
	}
	.title {
		display: block;
		min-width: 0;
		font-size: var(--fs-xs);
		font-weight: var(--fw-medium);
		line-height: 1.25;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.time {
		font-size: var(--fs-xs);
		line-height: 1.3;
		color: color-mix(in srgb, var(--q) var(--event-time-mix), var(--text));
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.done {
		position: absolute;
		right: 3px;
		bottom: 2px;
		display: grid;
		color: color-mix(in srgb, var(--q) 80%, var(--text));
	}
	.entry:has(.done) .title {
		padding-right: var(--space-3);
	}

	/* A subscribed calendar's event (`.event.feed`): softer fill, secondary text. */
	.entry.feed {
		color: var(--text-2);
	}
	.entry.feed .title {
		font-weight: var(--fw-regular);
	}

	/* All-day events of subscribed calendars, under the day in the sticky header. */
	.alldays {
		justify-self: stretch;
		display: grid;
		gap: 2px;
		min-width: 0;
		margin-top: var(--space-1);
	}
	.allday {
		display: block;
		min-width: 0;
		padding: 1px var(--space-2);
		color: var(--text-2);
		font-size: var(--fs-xs);
		line-height: 1.35;
		text-align: left;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		cursor: pointer;
	}
	@media (hover: hover) {
		.allday:hover {
			filter: brightness(1.2);
		}
	}

	/* The running/paused timer: accent outline, pulsing dot. */
	.entry.active {
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	.rec {
		display: inline-block;
		width: 6px;
		height: 6px;
		margin-right: var(--space-1);
		border-radius: 50%;
		background: var(--danger);
		vertical-align: 1px;
		animation: rec 2s ease-in-out infinite;
	}
	.paused .rec {
		background: var(--text-faint);
		animation: none;
	}
	@keyframes rec {
		50% {
			opacity: 0.35;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.rec {
			animation: none;
		}
	}

	/* ── Now line across the whole week ────────────────────── */
	.now-layer {
		position: relative;
		grid-row: 2;
		grid-column: 2 / -1;
		pointer-events: none;
		z-index: 3;
	}
	/* Apple Calendar's red now line (`--now-line`), a dot at its start. */
	.now {
		position: absolute;
		left: 0;
		right: 0;
		top: calc(
			var(--pad) + (var(--now) - var(--start)) * var(--cal-hour) / 60 - var(--now-line-w) / 2
		);
		height: var(--now-line-w);
		background: var(--now-line);
	}
	.now-dot {
		position: absolute;
		left: calc(var(--now-dot) / -2);
		top: calc((var(--now-line-w) - var(--now-dot)) / 2);
		width: var(--now-dot);
		height: var(--now-dot);
		border-radius: 50%;
		background: var(--now-line);
	}

	/*
	 * Phones: the day view — only the selected day, full width (no sideways scrolling); its
	 * header is one compact line (day + total); the now line only on today.
	 */
	@media (max-width: 720px) {
		.cal.day-view {
			height: max(
				360px,
				calc(100dvh - var(--nav-h-compact) - var(--tabbar-h) - var(--tabbar-lift) - 248px)
			);
			overflow-x: hidden;
			border-radius: var(--radius-lg);
			touch-action: pan-y pinch-zoom;
		}
		.day-view .grid {
			grid-template-columns: var(--cal-gutter) minmax(0, 1fr);
			min-width: 0;
		}
		.day-view .head:not(.sel),
		.day-view .col:not(.sel) {
			display: none;
		}
		.day-view .head.sel,
		.day-view .col.sel {
			grid-column: 2 !important;
		}
		.day-view .head {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
			padding: var(--space-2) var(--space-3);
		}
		.day-view .total {
			font-size: var(--fs-sm);
		}
		.day-view .alldays {
			flex-basis: 100%;
		}
		.day-view .now-layer.elsewhere {
			display: none;
		}
	}
</style>
