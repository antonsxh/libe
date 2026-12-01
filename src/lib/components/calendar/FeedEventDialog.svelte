<script lang="ts">
	import Button from '#lib/components/Button.svelte';
	import Dialog from '#lib/components/Dialog.svelte';
	import GroupedList from '#lib/components/GroupedList.svelte';
	import GroupedRow from '#lib/components/GroupedRow.svelte';
	import { sessionSpanLabel } from '#lib/calendar.ts';
	import type { FeedEvent } from '#lib/calendar-feeds.ts';
	import { addDays, dayRangeLabel, formatDayLabel } from '#lib/dates.ts';
	import { questColorVar } from '#lib/quest-colors.ts';
	import { useI18n } from '#lib/i18n/context.svelte.ts';

	/**
	 * Details of a subscribed calendar's event (#46) — the tap equivalent of the block's
	 * tooltip: title, time, place and calendar. A timed event that has begun offers
	 * "Log this time" (the Calendar's log dialog with its span, up to now).
	 */
	type Props = {
		event: FeedEvent;
		timeZone: string;
		/** Server clock (ms). */
		now: number;
		onclose: () => void;
		onlog: (event: Extract<FeedEvent, { allDay: false }>) => void;
	};
	let { event, timeZone, now, onclose, onlog }: Props = $props();
	const t = useI18n();
	let open = $state(true);

	const when = $derived.by(() => {
		if (event.allDay) {
			const last = addDays(event.endDay, -1);
			return last === event.startDay
				? `${formatDayLabel(event.startDay, { weekday: 'short', month: 'short', day: 'numeric' }, t.intl)} · ${t.calendar.feed.allDay}`
				: `${dayRangeLabel(event.startDay, last, t.intl)} · ${t.calendar.feed.allDay}`;
		}
		const day = new Intl.DateTimeFormat(t.intl, {
			timeZone,
			weekday: 'short',
			month: 'short',
			day: 'numeric'
		}).format(event.start);
		const span = sessionSpanLabel(
			{ startedAt: event.start, endedAt: Math.max(event.end, event.start + 60_000) },
			timeZone,
			t.intl
		);
		return `${day} · ${span}`;
	});
	const canLog = $derived(!event.allDay && event.start < now);
</script>

<Dialog bind:open onclosed={onclose} title={event.title || t.calendar.feed.untitled}>
	<div class="body" data-testid="feed-event-dialog">
		<GroupedList label={event.title || t.calendar.feed.untitled}>
			<GroupedRow label={t.calendar.feed.time}><span class="tabular">{when}</span></GroupedRow>
			{#if event.location}
				<GroupedRow label={t.calendar.feed.location}>
					<span class="value">{event.location}</span>
				</GroupedRow>
			{/if}
			<GroupedRow label={t.calendar.feed.calendar}>
				<span class="cal">
					<span class="dot" style:--q={questColorVar(event.color)} aria-hidden="true"></span>
					{event.calendar}
				</span>
			</GroupedRow>
		</GroupedList>
		{#if canLog && !event.allDay}
			{@const timed = event}
			<div class="actions dialog-actions">
				<Button
					variant="primary"
					onclick={() => {
						open = false;
						onlog(timed);
					}}
				>
					{t.calendar.feed.logTime}
				</Button>
			</div>
		{/if}
	</div>
</Dialog>

<style>
	.body {
		--grouped-bg: var(--grouped-bg-raised);
		--grouped-separator: var(--grouped-separator-raised);
		display: grid;
		gap: var(--space-5);
	}
	.value {
		overflow-wrap: anywhere;
		text-align: right;
	}
	.cal {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
	}
	.dot {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--q);
	}
	.actions {
		display: flex;
		justify-content: flex-end;
	}
</style>
