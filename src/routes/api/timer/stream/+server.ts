import { getTimerSnapshot } from '#lib/server/timer.ts';
import { subscribeTimer } from '#lib/server/timer-hub.ts';
import { registerDeviceStream } from '#lib/server/device-streams.ts';
import { isDeviceActive } from '#lib/server/devices.ts';
import { STREAM_HEARTBEAT_MS, type TimerSnapshot } from '#lib/timer.ts';
import type { RequestHandler } from './$types';

/**
 * Server-sent events: `event: timer` with the full {@link TimerSnapshot} on connect and on
 * every change (in-process pub/sub, see `timer-hub.ts`). Each push carries the server `now`
 * at send time so clients can correct their clock offset.
 *
 * `event: ping` (data: the server time) every `STREAM_HEARTBEAT_MS` keeps proxies from closing
 * an idle stream and lets clients notice a dead one: a comment line would be invisible to
 * `EventSource`, so it is a named event that clients without a listener simply ignore.
 *
 * The stream belongs to the requesting device (the auth hook guarantees one): revoking the
 * device closes it at once (in-process) and every heartbeat re-checks the device in the DB.
 */
export const GET: RequestHandler = async ({ request, locals }) => {
	const deviceId = locals.device!.id;
	const encoder = new TextEncoder();
	let cleanup = () => {};

	const stream = new ReadableStream<Uint8Array>({
		async start(controller) {
			let closed = false;
			const send = (chunk: string) => {
				if (closed) return;
				try {
					controller.enqueue(encoder.encode(chunk));
				} catch {
					cleanup();
				}
			};
			const push = (snapshot: TimerSnapshot) =>
				send(`event: timer\ndata: ${JSON.stringify({ ...snapshot, now: Date.now() })}\n\n`);

			const unsubscribe = subscribeTimer(push);
			const unregister = registerDeviceStream(deviceId, () => cleanup());
			const heartbeat = setInterval(async () => {
				if (!(await isDeviceActive(deviceId).catch(() => true))) return cleanup();
				send(`event: ping\ndata: ${Date.now()}\n\n`);
			}, STREAM_HEARTBEAT_MS);
			cleanup = () => {
				if (closed) return;
				closed = true;
				clearInterval(heartbeat);
				unsubscribe();
				unregister();
				request.signal.removeEventListener('abort', cleanup);
				try {
					controller.close();
				} catch {
					// already closed by the runtime
				}
			};
			request.signal.addEventListener('abort', cleanup);

			send('retry: 3000\n\n');
			push(await getTimerSnapshot());
		},
		cancel() {
			cleanup();
		}
	});

	return new Response(stream, {
		headers: {
			'content-type': 'text/event-stream; charset=utf-8',
			'cache-control': 'no-cache, no-transform',
			connection: 'keep-alive',
			'x-accel-buffering': 'no'
		}
	});
};
