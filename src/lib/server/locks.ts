/**
 * Locks that exist even when there is no row to lock. Row locks can't protect "nothing is
 * running" (another device may be starting a timer right now), so what has to happen one after
 * another takes one of these first in its transaction; the commit releases it. Whoever needs
 * both takes the timer's first.
 */
import { sql } from 'drizzle-orm';
import type { db } from '#lib/server/db/index.ts';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The active timer: whoever reads it to change it, or deletes what it may belong to. */
export async function lockTimer(tx: Tx): Promise<void> {
	await tx.execute(sql`select pg_advisory_xact_lock(1818845797, 1)`);
}

/**
 * The order of the task and quest lists: whoever reads a list to renumber it, or changes many of
 * its rows at once (two such statements could each hold a row the other one needs).
 */
export async function lockLists(tx: Tx): Promise<void> {
	await tx.execute(sql`select pg_advisory_xact_lock(1818845797, 2)`);
}
