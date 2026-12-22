/**
 * A fake calendar host for `calendar-feeds.spec.ts`: a local HTTP server on `FAKE_ICS_ORIGIN`
 * that serves whatever a test puts at a path (an ICS text, any other body, or an error
 * status) and counts the requests. The app under test may fetch it because `serverEnv` sets
 * `LIBE_CALENDAR_ALLOW_PRIVATE`.
 */
import { createServer, type Server } from 'node:http';
import { FAKE_ICS_ORIGIN, FAKE_ICS_PORT } from './env.ts';
import { uid } from './db.ts';

type Answer = { status: number; type: string; body: string };

export class FakeCalendarHost {
	#answers = new Map<string, Answer>();
	#hits = new Map<string, number>();
	#held = new Map<string, Promise<void>>();
	#server: Server | null = null;

	async start(): Promise<void> {
		this.#server = createServer(async (req, res) => {
			const path = new URL(req.url ?? '/', FAKE_ICS_ORIGIN).pathname;
			this.#hits.set(path, (this.#hits.get(path) ?? 0) + 1);
			await this.#held.get(path);
			const answer = this.#answers.get(path) ?? { status: 404, type: 'text/plain', body: '' };
			res.writeHead(answer.status, { 'content-type': answer.type }).end(answer.body);
		});
		await new Promise<void>((resolve, reject) => {
			this.#server!.once('error', reject);
			this.#server!.listen(FAKE_ICS_PORT, '127.0.0.1', resolve);
		});
	}

	async stop(): Promise<void> {
		await new Promise<void>((resolve) =>
			this.#server ? this.#server.close(() => resolve()) : resolve()
		);
	}

	/** A fresh feed URL that answers with `body` (default: an ICS calendar). */
	feed(body: string, opts: { status?: number; type?: string } = {}): string {
		const path = `/cal/${uid()}.ics`;
		this.set(`${FAKE_ICS_ORIGIN}${path}`, body, opts);
		return `${FAKE_ICS_ORIGIN}${path}`;
	}

	/** Changes what `url` answers from now on. */
	set(url: string, body: string, { status = 200, type = 'text/calendar' } = {}): void {
		this.#answers.set(new URL(url).pathname, { status, type, body });
	}

	/** `url` doesn't answer until the returned function is called. */
	hold(url: string): () => void {
		const path = new URL(url).pathname;
		let release = () => {};
		this.#held.set(path, new Promise((resolve) => (release = resolve)));
		return () => {
			this.#held.delete(path);
			release();
		};
	}

	hits(url: string): number {
		return this.#hits.get(new URL(url).pathname) ?? 0;
	}
}

/** An ICS calendar; `events` are `VEVENT` bodies (property lines). */
export function ics(name: string | null, ...events: string[][]): string {
	return [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		'PRODID:-//libe e2e//EN',
		...(name ? [`X-WR-CALNAME:${name}`] : []),
		...events.flatMap((lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT']),
		'END:VCALENDAR',
		''
	].join('\r\n');
}

/** `YYYYMMDD` of an ISO day. */
export const icsDay = (day: string) => day.replaceAll('-', '');
