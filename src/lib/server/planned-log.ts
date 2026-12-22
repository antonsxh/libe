/**
 * "Log as planned" (a planned block → a logged session). The block is read from the database,
 * so the span is the stored one; the rules are `plannedLogSpan` (only what has begun) and
 * `validateSessionSpan` (like every log).
 */
import { formatMinutes } from '#lib/dates.ts';
import { dayBounds, plannedLogSpan, validateSessionSpan, wallTimeToDate } from '#lib/manual-log.ts';
import type { ErrorCode } from '#lib/i18n/index.ts';
import { getBlock } from '#lib/server/blocks.ts';
import { createSessionIfUnlogged, hasLoggedTime } from '#lib/server/sessions.ts';
import { activeSessionSpan } from '#lib/server/timer.ts';

type Block = NonNullable<Awaited<ReturnType<typeof getBlock>>>;

/** The block's whole span as instants (`endMin` 1440 = the next midnight). */
function blockInstants(block: Block) {
	return {
		start: wallTimeToDate(block.day, block.startMin),
		end: block.endMin === 1440 ? dayBounds(block.day).end : wallTimeToDate(block.day, block.endMin)
	};
}

export type PlannedLogState =
	| { status: 'future' }
	| { status: 'logged' }
	| { status: 'ready'; from: string; to: string; upToNow: boolean };

/** What "Log as planned" would do for the block now; null when it is gone. */
export async function plannedLogState(blockId: string): Promise<PlannedLogState | null> {
	const block = await getBlock(blockId);
	if (!block) return null;
	const span = plannedLogSpan(block, new Date());
	if (!span) return { status: 'future' };
	const { start, end } = blockInstants(block);
	if (await hasLoggedTime(block.taskId, start, end)) return { status: 'logged' };
	const to = span.upToNow ? span.input.end : formatMinutes(block.endMin);
	return { status: 'ready', from: span.input.start, to, upToNow: span.upToNow };
}

export type PlannedLogResult =
	{ ok: true; id: string } | { ok: false; status: 400 | 409; error: ErrorCode };

export async function logPlannedBlock(blockId: string): Promise<PlannedLogResult> {
	const block = await getBlock(blockId);
	if (!block) return { ok: false, status: 400, error: 'blockGone' };
	const now = new Date();
	const span = plannedLogSpan(block, now);
	if (!span) return { ok: false, status: 400, error: 'logInFuture' };
	const result = validateSessionSpan(span.input, { now, active: await activeSessionSpan() });
	if (!result.ok)
		return { ok: false, status: 400, error: Object.values(result.errors).find((e) => e)! };
	const { startedAt, endedAt, durationMin } = result;
	const logged = await createSessionIfUnlogged(
		{ taskId: block.taskId, startedAt, endedAt, durationMin },
		blockInstants(block)
	);
	if (logged.ok) return logged;
	return logged.because === 'gone'
		? { ok: false, status: 400, error: 'blockGone' }
		: { ok: false, status: 409, error: 'blockAlreadyLogged' };
}
