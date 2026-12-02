/**
 * A fake webhook receiver for `webhooks.spec.ts`: a local HTTP server on
 * `FAKE_WEBHOOK_ORIGIN` that records every request (path, headers, raw body) and answers with
 * the status a test set for the path (default 202, like T3 Code). The app under test may send
 * to it because `serverEnv` sets `LIBE_WEBHOOK_ALLOW_PRIVATE`.
 */
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { FAKE_WEBHOOK_ORIGIN, FAKE_WEBHOOK_PORT } from './env.ts';
import { uid } from './db.ts';

export type Received = { path: string; headers: Record<string, string>; body: string };

export class FakeWebhookReceiver {
	#status = new Map<string, number>();
	#received: Received[] = [];
	#server: Server | null = null;

	async start(): Promise<void> {
		this.#server = createServer((req, res) => {
			const chunks: Buffer[] = [];
			req.on('data', (c: Buffer) => chunks.push(c));
			req.on('end', () => {
				const path = new URL(req.url ?? '/', FAKE_WEBHOOK_ORIGIN).pathname;
				const headers = Object.fromEntries(
					Object.entries(req.headers).map(([k, v]) => [k, String(v)])
				);
				this.#received.push({ path, headers, body: Buffer.concat(chunks).toString('utf8') });
				res.writeHead(this.#status.get(path) ?? 202, { 'content-type': 'application/json' });
				res.end('{}');
			});
		});
		await new Promise<void>((resolve, reject) => {
			this.#server!.once('error', reject);
			this.#server!.listen(FAKE_WEBHOOK_PORT, '127.0.0.1', resolve);
		});
	}

	async stop(): Promise<void> {
		await new Promise<void>((resolve) =>
			this.#server ? this.#server.close(() => resolve()) : resolve()
		);
	}

	/** A fresh hook URL (T3 Code's shape) that answers with `status`. */
	url(status = 202): string {
		const path = `/api/hooks/${uid()}/${uid()}`;
		this.#status.set(path, status);
		return `${FAKE_WEBHOOK_ORIGIN}${path}`;
	}

	setStatus(url: string, status: number): void {
		this.#status.set(new URL(url).pathname, status);
	}

	/** Requests received for `url`, oldest first. */
	received(url: string): Received[] {
		const path = new URL(url).pathname;
		return this.#received.filter((r) => r.path === path);
	}
}

/** Whether a request carries libe's signature of its body with `secret`. */
export function signedWith(r: Received, secret: string): boolean {
	const expected = 'sha256=' + createHmac('sha256', secret).update(r.body).digest('hex');
	return r.headers['x-libe-signature'] === expected;
}
