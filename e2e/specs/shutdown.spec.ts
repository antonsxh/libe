/**
 * A clean stop (`server/shutdown.ts`): on SIGTERM (`docker compose down`, an update) the server
 * finishes the requests in progress, closes the live streams and its database connections and
 * exits — well before Docker's 10 s, after which it would be killed.
 */
import { test, expect } from '../support/fixtures.ts';
import { E2E_DB, SPARE_PORT } from '../support/env.ts';
import { bearer } from '../support/auth.ts';
import { AppServer } from '../support/server.ts';

/** Far more than a clean stop needs, far less than Docker's 10 s. */
const GRACE_MS = 6_000;

test('SIGTERM: live streams close, a request in progress is still answered, then the server exits', async ({
	sql,
	token
}) => {
	const server = new AppServer(SPARE_PORT, E2E_DB);
	await server.start();
	const lock = await sql.reserve();
	try {
		const stream = await fetch(`${server.base}/api/timer/stream`, { headers: bearer(token) });
		const reader = stream.body!.getReader();
		expect((await reader.read()).done).toBe(false);
		const streamEnded = (async () => {
			while (!(await reader.read()).done);
			return true;
		})();

		// A request in progress: it waits for the settings row, which this test holds back.
		await lock`begin`;
		await lock`lock table settings in access exclusive mode`;
		const slow = fetch(`${server.base}/api/search?q=anything`, { headers: bearer(token) });
		await expect
			.poll(
				async () =>
					(
						await sql`
							select count(*)::int as n from pg_locks
							where relation = 'settings'::regclass and not granted`
					)[0].n
			)
			.toBeGreaterThan(0);

		let running = true;
		const exit = server.terminate(GRACE_MS).then((code) => ((running = false), code));
		expect(await streamEnded).toBe(true);
		expect(running).toBe(true);

		await lock`commit`;
		expect((await slow).status).toBe(200);
		expect(await exit).toBe(0);
		// Its database connections are gone with it.
		await expect(fetch(`${server.base}/api/health`)).rejects.toThrow();
	} finally {
		await lock`rollback`.catch(() => {});
		lock.release();
		await server.stop();
	}
});
