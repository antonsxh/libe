import { json } from '@sveltejs/kit';
import { count, eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { calendarFeeds, pushSubscriptions } from '#lib/server/db/schema.ts';
import { jobHealth } from '#lib/server/job-health.ts';
import { log } from '#lib/server/log.ts';
import { getLabs } from '#lib/server/webhooks.ts';
import type { JobState } from '#lib/job-health.ts';
import type { RequestHandler } from './$types';

/** Whether a feature is in use; a failing probe counts as "not in use" (the DB check decides). */
const probe = (run: () => Promise<boolean>) => run().catch(() => false);

/**
 * Liveness + DB connectivity (the Docker healthcheck) plus the background jobs' states.
 * 200 whenever the database answers — a stale job is reported, not punished: restarting the
 * container would not fix it. 503 only when the database is down. Only the three states
 * (`ok` | `stale` | `off`) are public, never messages or URLs (details are in the logs).
 */
export const GET: RequestHandler = async () => {
	try {
		await db.execute(sql`select 1`);
	} catch (err) {
		log.error('health: database check failed', { err });
		return json(
			{ ok: false, db: 'down' },
			{ status: 503, headers: { 'cache-control': 'no-store' } }
		);
	}
	const [push, webhooks, calendars] = await Promise.all([
		probe(async () => ((await db.select({ n: count() }).from(pushSubscriptions))[0]?.n ?? 0) > 0),
		probe(async () => (await getLabs()).includes('webhooks')),
		probe(
			async () =>
				((
					await db.select({ n: count() }).from(calendarFeeds).where(eq(calendarFeeds.enabled, true))
				)[0]?.n ?? 0) > 0
		)
	]);
	const jobs: Record<'push' | 'webhooks' | 'calendars', JobState> = {
		push: jobHealth.state('push', push),
		webhooks: jobHealth.state('webhooks', webhooks),
		calendars: jobHealth.state('calendars', calendars)
	};
	return json({ ok: true, db: 'up', jobs }, { headers: { 'cache-control': 'no-store' } });
};
