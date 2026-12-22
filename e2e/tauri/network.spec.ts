/**
 * The desktop app (Linux/WebKitGTK) when the network drops under it without closing its
 * connections — the Wi-Fi stays up while the internet goes, the router comes back with a new
 * address. Nothing tells the webview: its live stream just goes quiet, and before the fix the
 * page showed a timer that had been stopped elsewhere and its tabs stopped switching until the
 * app was restarted by hand.
 *
 * `Link` sits between the app and an HTTPS (HTTP/2, like Caddy) front of the server: `cut()`
 * turns every open connection into a black hole (bytes vanish, nothing closes); after
 * `restore()` new connections get through, the old ones stay dead. WebKit puts every request on
 * the one dead HTTP/2 connection and never drops it, so the app has to restart. (Over plain
 * HTTP the page may also get past its dead connections by itself.) The debug build accepts the
 * throwaway certificate through `LIBE_TAURI_TEST_CERT` (webview) and `SSL_CERT_FILE` (Rust).
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import http2 from 'node:http2';
import net from 'node:net';
import { homedir } from 'node:os';
import { Builder, By, until, type WebDriver } from 'selenium-webdriver';
import { test, expect } from '@playwright/test';
import { COOKIE, OUTPUT, ROOT, SETUP_SECRET } from '../support/env.ts';
import { bearer, issueCode } from '../support/auth.ts';
import { AppServer } from '../support/server.ts';

const BUILT = `${ROOT}src-tauri/target/debug/libe`;
const DB = 'libe_e2e_tnet';
const SERVER_PORT = 3132;
/** What the app connects to (through `Link`). */
const LINK_PORT = 3133;
/** HTTPS (HTTP/2) in front of the server, behind `Link`. */
const TLS_PORT = 3134;
const DRIVER_PORT = 4450;
/**
 * The server pings its timer stream this often (`LIBE_STREAM_HEARTBEAT_TEST_MS`) instead of
 * every 20 s; pages then count a stream dead after `streamSilentMs(2 s)` = 6 s of silence
 * instead of 45 s (`src/lib/timer.ts`), so the test needs seconds, not minutes, of real waiting.
 */
const HEARTBEAT_MS = 2_000;
const SILENT_MS = 6_000;
/** `CHECK_TIMEOUT` in src-tauri/src/server.rs: how long the app tries an unreachable server. */
const APP_CHECK_MS = 8_000;
const STATE = `${OUTPUT}/tauri-network/`;
/**
 * A copy of the app: this spec finds and kills its processes by path (`pgrep -f`), and
 * tauri.spec.ts, which runs at the same time, does the same with `BUILT`.
 */
const BIN = `${STATE}bin/libe-network`;
const TLS_DIR = `${STATE}tls/`;

/** Paths of the requests that reached the server through `Link`. */
let requests: string[] = [];

/** A network link that can drop without closing anything. */
class Link {
	#online = true;
	#conns = new Set<{ dead: boolean; client: net.Socket; up?: net.Socket }>();
	#server: net.Server;

	constructor(target: number) {
		this.#server = net.createServer((client) => {
			const c: { dead: boolean; client: net.Socket; up?: net.Socket } = {
				dead: !this.#online,
				client
			};
			this.#conns.add(c);
			client.on('error', () => {});
			client.on('close', () => this.#conns.delete(c));
			if (c.dead) return; // offline: the connection is accepted, then nothing
			const up = net.connect(target, '127.0.0.1');
			c.up = up;
			up.on('error', () => {});
			client.on('data', (d) => !c.dead && up.write(d));
			up.on('data', (d) => !c.dead && client.write(d));
			client.on('close', () => up.destroy());
			up.on('close', () => !c.dead && client.destroy());
		});
	}
	listen(port: number) {
		return new Promise<void>((r) => this.#server.listen(port, '127.0.0.1', r));
	}
	cut() {
		this.#online = false;
		for (const c of this.#conns) c.dead = true;
	}
	restore() {
		this.#online = true;
	}
	close() {
		for (const c of this.#conns) {
			c.client.destroy();
			c.up?.destroy();
		}
		this.#server.close();
	}
}

/** A throwaway CA and a certificate for 127.0.0.1 signed by it (rustls refuses a CA as leaf). */
function makeCertificate() {
	mkdirSync(TLS_DIR, { recursive: true });
	const ssl = (...args: string[]) => execFileSync('openssl', args, { stdio: 'ignore' });
	ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=libe e2e CA',
		'-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign',
		'-keyout', `${TLS_DIR}ca.key`, '-out', `${TLS_DIR}ca.crt`); // prettier-ignore
	ssl('req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=127.0.0.1',
		'-keyout', `${TLS_DIR}tls.key`, '-out', `${TLS_DIR}tls.csr`); // prettier-ignore
	writeFileSync(
		`${TLS_DIR}ext.cnf`,
		'subjectAltName=IP:127.0.0.1\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n'
	);
	ssl('x509', '-req', '-days', '2', '-in', `${TLS_DIR}tls.csr`, '-CA', `${TLS_DIR}ca.crt`,
		'-CAkey', `${TLS_DIR}ca.key`, '-CAcreateserial', '-extfile', `${TLS_DIR}ext.cnf`,
		'-out', `${TLS_DIR}tls.crt`); // prettier-ignore
}

/** HTTPS with HTTP/2 (like Caddy) in front of the server, streaming responses through. */
function startTls(): Promise<http2.Http2SecureServer> {
	const hop = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'host']);
	const tls = http2.createSecureServer(
		{
			key: readFileSync(`${TLS_DIR}tls.key`),
			cert: readFileSync(`${TLS_DIR}tls.crt`),
			allowHTTP1: true
		},
		(req, res) => {
			requests.push(req.url.split('?')[0]);
			const headers: http.OutgoingHttpHeaders = { host: `127.0.0.1:${LINK_PORT}` };
			for (const [k, v] of Object.entries(req.headers))
				if (!k.startsWith(':') && !hop.has(k)) headers[k] = v;
			const up = http.request(
				{ host: '127.0.0.1', port: SERVER_PORT, method: req.method, path: req.url, headers },
				(answer) => {
					const out: http.OutgoingHttpHeaders = {};
					for (const [k, v] of Object.entries(answer.headers)) if (!hop.has(k)) out[k] = v;
					res.writeHead(answer.statusCode ?? 502, out);
					answer.pipe(res);
				}
			);
			up.on('error', () => res.destroy());
			res.on('close', () => up.destroy());
			req.pipe(up);
		}
	);
	return new Promise((r) => tls.listen(TLS_PORT, '127.0.0.1', () => r(tls)));
}

let server: AppServer | null = null;
let link: Link | null = null;
let tls: http2.Http2SecureServer | null = null;
let driver: ChildProcess | null = null;
let wd: WebDriver | null = null;
let admin = '';

test.beforeAll(() => {
	test.skip(!process.env.DISPLAY, 'needs an X display — run via `bun run test:tauri` (xvfb-run)');
	expect(
		existsSync(BUILT),
		`${BUILT} — build it with \`bun run tauri build --debug --no-bundle\``
	).toBe(true);
	rmSync(STATE, { recursive: true, force: true });
	mkdirSync(`${STATE}bin`, { recursive: true });
	copyFileSync(BUILT, BIN);
	makeCertificate();
});

test.afterEach(async () => {
	await wd?.quit().catch(() => {});
	wd = null;
	driver?.kill();
	driver = null;
	// A restarted app is no longer the driver's child.
	try {
		execFileSync('pkill', ['-f', BIN]);
	} catch {
		// none left
	}
	link?.close();
	tls?.close();
	link = tls = null;
	await server?.stop();
});

/** Server, HTTPS front, link and a tauri-driver whose app is paired through them. */
async function setUp(): Promise<WebDriver> {
	const base = `https://127.0.0.1:${LINK_PORT}`;
	requests = [];
	server = new AppServer(SERVER_PORT, DB, base);
	await server.start({
		reset: true,
		env: { LIBE_STREAM_HEARTBEAT_TEST_MS: String(HEARTBEAT_MS) }
	});
	admin = await pairAdmin(server.base, base);
	tls = await startTls();
	link = new Link(TLS_PORT);
	await link.listen(LINK_PORT);
	const home = `${STATE}app/`;
	mkdirSync(home, { recursive: true });
	driver = spawn(
		`${homedir()}/.cargo/bin/tauri-driver`,
		['--port', String(DRIVER_PORT), '--native-port', String(DRIVER_PORT + 1)],
		{
			env: {
				...process.env,
				HOME: home,
				XDG_DATA_HOME: `${home}data`,
				XDG_CONFIG_HOME: `${home}config`,
				XDG_CACHE_HOME: `${home}cache`,
				LIBE_TAURI_CREDENTIALS_FILE: `${home}credentials.json`,
				LIBE_TAURI_TEST_CERT: `${TLS_DIR}tls.crt`,
				SSL_CERT_FILE: `${TLS_DIR}ca.crt`,
				WEBKIT_DISABLE_DMABUF_RENDERER: '1',
				LIBGL_ALWAYS_SOFTWARE: '1'
			},
			stdio: 'ignore'
		}
	);
	await expect
		.poll(() =>
			fetch(`http://127.0.0.1:${DRIVER_PORT}/status`).then(
				(r) => r.ok,
				() => false
			)
		)
		.toBe(true);
	wd = await new Builder()
		.usingServer(`http://127.0.0.1:${DRIVER_PORT}/`)
		.withCapabilities({ browserName: 'wry', 'tauri:options': { application: BIN } })
		.build();
	const d = wd;
	await d.wait(until.elementLocated(By.id('server')), 20_000);
	await d.findElement(By.id('server')).sendKeys(base);
	const { code } = await issueCode(server.base, admin);
	await d.findElement(By.id('code')).sendKeys(code.replace(' ', ''));
	await d.findElement(By.id('submit')).click();
	await d.wait(async () => (await d.getCurrentUrl()) === `${base}/`, 20_000);
	await d.wait(until.elementLocated(By.css('html[data-timer=live]')), 20_000);
	return d;
}

/** The admin browser's token: `/setup` directly, with the public origin its form check expects. */
async function pairAdmin(direct: string, origin: string): Promise<string> {
	const res = await fetch(`${direct}/setup`, {
		method: 'POST',
		redirect: 'manual',
		headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({ secret: SETUP_SECRET, name: 'Admin browser', next: '/' })
	});
	const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE}=`));
	if (!cookie) throw new Error(`pairing via /setup failed: ${res.status}`);
	return cookie.slice(COOKIE.length + 1).split(';')[0];
}

/** Another device (the admin browser) uses the timer. */
async function timer(body: Record<string, unknown>) {
	const res = await fetch(`${server!.base}/api/timer`, {
		method: 'POST',
		headers: { ...bearer(admin), 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	expect(res.ok).toBe(true);
}
/** A running timer the app shows, then the network drops and the timer is stopped elsewhere. */
async function stopWhileCut(d: WebDriver) {
	const res = await fetch(`${server!.base}/api/tasks`, {
		method: 'POST',
		headers: { ...bearer(admin), 'content-type': 'application/json' },
		body: JSON.stringify({ text: 'Offline focus', to: 'today' })
	});
	const task = (await res.json()) as { id: string };
	await timer({ action: 'start', taskId: task.id, mode: 'focus' });
	await d.wait(until.elementLocated(By.css('[data-testid=mini-player]')), 20_000);
	link!.cut();
	await timer({ action: 'stop' });
}
const miniPlayer = (d: WebDriver) => d.findElements(By.css('[data-testid=mini-player]'));
const appPids = () => {
	try {
		return execFileSync('pgrep', ['-f', BIN]).toString().trim();
	} catch {
		return '';
	}
};

test('offline nothing happens; once the server answers again, the app restarts on a fresh connection', async () => {
	test.setTimeout(180_000);
	const d = await setUp();
	const pid = appPids();
	expect(pid).not.toBe('');
	await stopWhileCut(d);
	// Two silent streams in a row make the page ask the app, which can't reach the server
	// either: no restart while offline. Long enough for that, the app's check timing out and
	// one more round.
	await new Promise((r) => setTimeout(r, 3 * SILENT_MS + APP_CHECK_MS + 4_000));
	expect(appPids()).toBe(pid);
	expect((await miniPlayer(d)).length).toBe(1); // still the stale state; nothing got through
	requests = [];
	link!.restore();
	await expect.poll(appPids, { timeout: 120_000, intervals: [1_000] }).not.toBe(pid);
	// The new app opens libe on a fresh connection, its stream and all.
	await expect
		.poll(() => requests.includes('/') && requests.includes('/api/timer/stream'), {
			timeout: 30_000
		})
		.toBe(true);
	expect(appPids()).not.toBe('');
});
