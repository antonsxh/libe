/**
 * Locks that exist even when there is no row to lock. Row locks can't protect "nothing is
 * running" (another device may be starting a timer right now), so what has to happen one after
 * another takes one of these first in its transaction; the commit releases it.
 */
import { sql } from 'drizzle-orm';
import type { db } from '#lib/server/db/index.ts';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The active timer: whoever reads it to change it, or deletes what it may belong to. */
export async function lockTimer(tx: Tx): Promise<void> {
	await tx.execute(sql`select pg_advisory_xact_lock(1818845797, 1)`);
}
