/**
 * The Tauri 2 shell end to end (Linux/WebKitGTK): bundled pairing page, pairing over
 * `POST /api/pair` from Rust, session bootstrap into the webview, token reuse on restart,
 * revocation and "Change server / Unpair…" in Settings, the unreachable-server view, the
 * auto-updater driven from the server's Settings page (against a local, test-signed feed),
 * the Ctrl+R / Ctrl+Q shortcuts that replace the menu bar on Linux/Windows, and a Nix build
 * (`LIBE_DISTRIBUTION=nix`), which never updates itself.
 *
 * Headless boxes have no Secret Service, so the debug build stores its credentials in
 * `LIBE_TAURI_CREDENTIALS_FILE`; the updater reads `LIBE_UPDATER_FEED` / `LIBE_UPDATER_PUBKEY`
 * and `LIBE_DISTRIBUTION` (all honoured at runtime only in debug builds).
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir } from 'node:os';
import { Builder, By, Key, until, type WebDriver } from 'selenium-webdriver';
import { test, expect } from '@playwright/test';
import { OUTPUT, ROOT } from '../support/env.ts';
import { bearer, issueCode, pairWithSecret } from '../support/auth.ts';
import { connect, type Sql } from '../support/db.ts';
import { AppServer } from '../support/server.ts';

const BIN = `${ROOT}src-tauri/target/debug/libe`;
const DB = 'libe_e2e_tauri';
const server = new AppServer(3125, DB);
const BASE = server.base;
const STATE = `${OUTPUT}/tauri-state/`;
const CREDS = `${STATE}credentials.json`;
const DRIVER_PORT = 4444;
const FEED = `${STATE}feed/`;
const TAURI_CLI = `${ROOT}node_modules/.bin/tauri`;
/** The version the app reports: the committed one, which every stable release bumps. */
const APP_VERSION: string = JSON.parse(
	readFileSync(`${ROOT}src-tauri/tauri.conf.json`, 'utf8')
).version;
/** What the fake update feed announces per track (a plain `x.y.z` build → stable track). */
const RELEASES = { stable: '9.9.9', nightly: '9.9.10-nightly.20261119.1' } as const;

let driver: ChildProcess;
let driverEnv: NodeJS.ProcessEnv;
/** A second driver whose app runs as a Nix build (`LIBE_DISTRIBUTION=nix`, debug override). */
let nixDriver: ChildProcess | null = null;
let sql: Sql;
let admin: string;
let wd: WebDriver | null = null;
let feed: Server;
/** Serve a signature of another key for this track (a tampered update). */
const tampered = new Set<string>();

/** A test signing key and one signed payload per track, like the release pipeline makes. */
function signedFeed(): string {
	mkdirSync(FEED, { recursive: true });
	const key = `${FEED}test.key`;
	const other = `${FEED}other.key`;
	for (const k of [key, other])
		execFileSync(TAURI_CLI, ['signer', 'generate', '--ci', '-p', '', '-f', '-w', k], {
			stdio: 'ignore'
		});
	for (const [track, version] of Object.entries(RELEASES)) {
		const file = `${FEED}${track}.bin`;
		writeFileSync(file, randomBytes(256 * 1024));
		for (const [k, suffix] of [
			[key, 'good'],
			[other, 'bad']
		]) {
			execFileSync(
				TAURI_CLI,
				['signer', 'sign', '-k', readFileSync(k, 'utf8'), '-p', '', '--app-version', version, file],
				{ stdio: 'ignore' }
			);
			writeFileSync(`${file}.${suffix}`, readFileSync(`${file}.sig`));
		}
	}
	return readFileSync(`${key}.pub`, 'utf8').trim();
}

/** `/<track>.json` → Tauri update manifest; `/<track>.bin` → the payload. */
async function startFeed(): Promise<string> {
	feed = createServer((req, res) => {
		const m = /^\/(stable|nightly)\.(json|bin)$/.exec(req.url ?? '');
		if (!m) return void res.writeHead(404).end();
		const track = m[1] as keyof typeof RELEASES;
		if (m[2] === 'bin') return void res.end(readFileSync(`${FEED}${track}.bin`));
		const base = `http://127.0.0.1:${(feed.address() as AddressInfo).port}`;
		const sig = readFileSync(`${FEED}${track}.bin.${tampered.has(track) ? 'bad' : 'good'}`, 'utf8');
		res.setHeader('content-type', 'application/json');
		res.end(
			JSON.stringify({
				version: RELEASES[track],
				notes: 'test',
				pub_date: new Date().toISOString(),
				// a `--no-bundle` build has no bundle type: plain `{os}-{arch}` key
				platforms: { 'linux-x86_64': { signature: sig.trim(), url: `${base}/${track}.bin` } }
			})
		);
	});
	await new Promise<void>((r) => feed.listen(0, '127.0.0.1', r));
	return `http://127.0.0.1:${(feed.address() as AddressInfo).port}`;
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
	test.skip(!process.env.DISPLAY, 'needs an X display — run via `bun run test:tauri` (xvfb-run)');
	expect(
		existsSync(BIN),
		`${BIN} — build it with \`bun run tauri build --debug --no-bundle\``
	).toBe(true);
	rmSync(STATE, { recursive: true, force: true });
	mkdirSync(STATE, { recursive: true });
	await server.start({ reset: true });
	sql = connect(DB);
	admin = await pairWithSecret(BASE, { name: 'Admin browser' });
	const pubkey = signedFeed();
	const feedUrl = await startFeed();
	driverEnv = {
		...process.env,
		HOME: STATE, // window state + WebKit data land here, not in the real home
		XDG_DATA_HOME: `${STATE}data`,
		XDG_CONFIG_HOME: `${STATE}config`,
		XDG_CACHE_HOME: `${STATE}cache`,
		LIBE_TAURI_CREDENTIALS_FILE: CREDS,
		LIBE_UPDATER_FEED: feedUrl,
		LIBE_UPDATER_PUBKEY: pubkey,
		WEBKIT_DISABLE_DMABUF_RENDERER: '1',
		LIBGL_ALWAYS_SOFTWARE: '1'
	};
	driver = await startDriver(DRIVER_PORT, driverEnv);
});

/**
 * tauri-driver on `port`, its WebKitWebDriver on `port + 1` (two drivers must not share the
 * default native port); the apps it starts inherit `env`.
 */
async function startDriver(port: number, env: NodeJS.ProcessEnv): Promise<ChildProcess> {
	const args = ['--port', String(port), '--native-port', String(port + 1)];
	const child = spawn(`${homedir()}/.cargo/bin/tauri-driver`, args, { env, stdio: 'ignore' });
	await expect
		.poll(() =>
			fetch(`http://127.0.0.1:${port}/status`).then(
				(r) => r.ok,
				() => false
			)
		)
		.toBe(true);
	return child;
}

test.afterAll(async () => {
	await wd?.quit().catch(() => {});
	driver?.kill();
	nixDriver?.kill();
	feed?.close();
	await sql?.end();
	await server.stop();
});

async function launch(port = DRIVER_PORT): Promise<WebDriver> {
	await wd?.quit().catch(() => {});
	wd = await new Builder()
		.usingServer(`http://127.0.0.1:${port}/`)
		.withCapabilities({ browserName: 'wry', 'tauri:options': { application: BIN } })
		.build();
	return wd;
}
const visible = async (d: WebDriver, id: string, ms = 20_000) =>
	d.wait(until.elementIsVisible(await d.wait(until.elementLocated(By.id(id)), ms)), ms);
/**
 * Waits until the element shows text containing `text` — also across page loads (a start
 * may pass through the local page more than once, which makes found elements stale).
 */
async function waitForText(d: WebDriver, id: string, text: string) {
	let last = '';
	await d
		.wait(async () => {
			try {
				const el = await d.findElement(By.id(id));
				last = (await el.isDisplayed()) ? await el.getText() : '';
			} catch {
				last = '';
			}
			return last.includes(text);
		}, 20_000)
		.catch(() => {
			throw new Error(`#${id} never showed "${text}" (last: "${last}")`);
		});
}
async function onLibe(d: WebDriver, path = '/') {
	await d.wait(async () => (await d.getCurrentUrl()) === `${BASE}${path}`, 20_000);
	await d.wait(until.elementLocated(By.css('html[data-timer=live]')), 20_000);
}
async function pair(d: WebDriver, name?: string) {
	const { code } = await issueCode(BASE, admin);
	const field = await d.findElement(By.id('code'));
	await field.clear();
	await field.sendKeys(code.replace(' ', ''));
	if (name) {
		const n = await d.findElement(By.id('name'));
		await n.clear();
		await n.sendKeys(name);
	}
	await d.findElement(By.id('submit')).click();
	await onLibe(d);
}
/** The desktop app's section of the server's Settings page (only rendered inside the app). */
async function desktopSettings(d: WebDriver) {
	await d.get(`${BASE}/settings?section=desktop`);
	await onLibe(d, '/settings?section=desktop');
	await visible(d, 'desktop-title');
}
/** A button of that section. */
const button = (d: WebDriver, text: string) =>
	d.findElement(
		By.xpath(`//section[@aria-labelledby="desktop-title"]//button[normalize-space()="${text}"]`)
	);
/** Is the app process (started by tauri-driver) still running? */
const appRunning = () => {
	try {
		execFileSync('pgrep', ['-f', BIN], { stdio: 'ignore' });
		return true;
	} catch {
		return false;
	}
};
/** Ctrl+<key> as real key events (WebDriver actions → WebKit). */
const ctrl = (d: WebDriver, key: string) =>
	d.actions().keyDown(Key.CONTROL).sendKeys(key).keyUp(Key.CONTROL).perform();
/** The app exits while WebDriver still sends the key-up, so that request fails. */
async function quitWithCtrlQ(d: WebDriver) {
	await ctrl(d, 'q').catch(() => {});
	await expect.poll(appRunning).toBe(false);
}
/** Ctrl+R reloads the current page: a marker set on `window` is gone afterwards. */
async function expectCtrlRReloads(d: WebDriver) {
	await d.executeScript('window.__libeMarker = 1');
	await ctrl(d, 'r');
	await d.wait(async () => (await d.executeScript('return window.__libeMarker')) == null, 20_000);
}

test("first start shows the bundled pairing page; a wrong code shows the server's message", async () => {
	const d = await launch();
	await visible(d, 'view-pair');
	expect(await d.getCurrentUrl()).toMatch(/^tauri:\/\/localhost/);
	expect(await d.findElement(By.id('name')).getAttribute('value')).toBe('Linux app');
	await d.findElement(By.id('server')).sendKeys(BASE);
	await d.findElement(By.id('code')).sendKeys('000000');
	await d.findElement(By.id('submit')).click();
	expect(await (await visible(d, 'error')).getText()).toContain('Wrong code');
});

test('pairing opens libe with a live stream, as a "tauri" device; the token stays out of the URL', async () => {
	const d = wd!;
	await pair(d, 'Tauri e2e');
	const [dev] = await sql`select kind from devices where name = 'Tauri e2e' and revoked_at is null`;
	expect(dev.kind).toBe('tauri');
	const stored = JSON.parse(readFileSync(CREDS, 'utf8'));
	expect(stored.server).toBe(BASE);
	expect(stored.token).toMatch(/^[\w-]{43}$/);
	expect(await d.getCurrentUrl()).not.toContain('token');
	await d.get(`${BASE}/plan`);
	await onLibe(d, '/plan');
});

/** The document's referrer: `/pair/session` after the session bootstrap, empty after a direct start. */
const referrer = (d: WebDriver) => d.executeScript<string>('return document.referrer');

test('a restart opens Home directly — no session bootstrap while the cookie is valid; no menu bar', async () => {
	const d = await launch();
	await onLibe(d);
	// The cookie from the pairing is still in the webview's persistent store: the app loads
	// `/` at once instead of `/pair/session` first (one navigation, no extra round trips).
	expect(await referrer(d)).toBe('');
	// Linux/Windows have no native menu bar: the webview fills the whole window (Xvfb has no
	// window manager, so there is no title bar either). With the old "libe" GTK menu bar the
	// webview was ~25 px shorter than the window.
	expect(await d.executeScript('return window.outerHeight - window.innerHeight')).toBe(0);
});

test('a lost cookie is restored on the next start through the session bootstrap', async () => {
	let d = wd!;
	await d.manage().deleteAllCookies();
	d = await launch();
	// `/` → the server's redirect to `/pair` → the navigation guard → `/pair/session` → Home.
	await onLibe(d);
	expect(await referrer(d)).toBe(`${BASE}/pair/session`);
	await d.get(`${BASE}/plan`); // the cookie is back: no bootstrap for the next page
	await onLibe(d, '/plan');
	expect(await referrer(d)).toBe('');
});

test('the desktop app runs without a service worker and removes an earlier one', async () => {
	const d = wd!;
	// What an earlier app version left behind: libe's worker and its cache.
	await d.executeAsyncScript(`
		const done = arguments[arguments.length - 1];
		navigator.serviceWorker
			.register('/service-worker.js', { type: 'module' })
			.then(() => navigator.serviceWorker.ready)
			.then(() => caches.open('libe-old'))
			.then(() => done(), (e) => done(String(e)));`);
	const leftovers = () =>
		d.executeAsyncScript<number>(`
			const done = arguments[arguments.length - 1];
			Promise.all([navigator.serviceWorker.getRegistrations(), caches.keys()]).then(
				([regs, keys]) => done(regs.length + keys.filter((k) => k.startsWith('libe-')).length)
			);`);
	expect(await leftovers()).toBeGreaterThan(0);
	await d.navigate().refresh();
	await onLibe(d, '/plan');
	await d.wait(async () => (await leftovers()) === 0, 20_000);
});

/** Revoke a device as the admin browser would (Settings → Devices). */
async function revokeDevice(name: string) {
	const [{ id }] = await sql`select id from devices where name = ${name} and revoked_at is null`;
	const res = await fetch(`${BASE}/settings?/revoke`, {
		method: 'POST',
		headers: {
			...bearer(admin),
			origin: BASE,
			accept: 'application/json',
			'content-type': 'application/x-www-form-urlencoded'
		},
		body: `id=${id}`
	});
	expect(res.ok).toBe(true);
}

test('revoking the app in Settings brings it back to pairing, server kept', async () => {
	const d = wd!;
	await revokeDevice('Tauri e2e');
	await visible(d, 'view-pair');
	expect(await (await visible(d, 'notice')).getText()).toContain('revoked on another device');
	expect(existsSync(CREDS)).toBe(false);
	expect(await d.findElement(By.id('server')).getAttribute('value')).toBe(BASE);
});

test('a device revoked while the app was closed starts on the pairing page', async () => {
	let d = wd!;
	await pair(d, 'Tauri closed');
	await d.quit();
	wd = null;
	await revokeDevice('Tauri closed');
	d = await launch();
	// `/` → the server's redirect to `/pair` → the token check says revoked → pairing.
	await waitForText(d, 'notice', 'signed out');
	expect(existsSync(CREDS)).toBe(false);
	expect(await d.findElement(By.id('server')).getAttribute('value')).toBe(BASE);
});

test('Settings → Desktop app "Change server / Unpair…" revokes the device and returns to pairing', async () => {
	const d = wd!;
	await pair(d, 'Tauri unpair');
	expect(existsSync(CREDS)).toBe(true);
	await desktopSettings(d);
	await button(d, 'Change server / Unpair…').click();
	// An inline confirmation first: Cancel keeps everything as it is.
	await button(d, 'Cancel').click();
	await button(d, 'Change server / Unpair…').click();
	expect(existsSync(CREDS)).toBe(true);
	await button(d, 'Unpair').click();
	await visible(d, 'view-pair');
	expect(await d.getCurrentUrl()).toMatch(/^tauri:\/\/localhost/);
	expect(existsSync(CREDS)).toBe(false);
	expect(await d.findElement(By.id('server')).getAttribute('value')).toBe(BASE);
	// Ready to change the server: the old address is focused and selected.
	expect(
		await d.executeScript(
			`const s = document.getElementById('server');
			return document.activeElement === s && s.selectionStart === 0 && s.selectionEnd === s.value.length;`
		)
	).toBe(true);
	// The app revokes the device on the server once it has left the server's page.
	await expect
		.poll(async () => {
			const [dev] = await sql`select revoked_at from devices where name = 'Tauri unpair'`;
			return dev.revoked_at;
		})
		.not.toBeNull();
});

test('signing out this device in Settings → Devices says it was signed out here', async () => {
	const d = wd!;
	await pair(d, 'Tauri self');
	await d.get(`${BASE}/settings?section=devices`);
	await onLibe(d, '/settings?section=devices');
	const click = async (xpath: string) =>
		(
			await d.wait(until.elementIsVisible(await d.wait(until.elementLocated(By.xpath(xpath)))))
		).click();
	await click(`//button[@data-testid="device-row"][contains(., "Tauri self")]`);
	await click(`//button[contains(@class, "danger")][normalize-space()="Sign out"]`);
	await click(`//form//button[@type="submit"][normalize-space()="Sign out"]`);
	await visible(d, 'view-pair');
	expect(await (await visible(d, 'notice')).getText()).toBe(
		'You signed out this device. Pair it again with a new code.'
	);
	expect(existsSync(CREDS)).toBe(false);
	const [dev] = await sql`select revoked_at from devices where name = 'Tauri self'`;
	expect(dev.revoked_at).not.toBeNull();
});

test('with the server down the app says so, and Retry works once it is back', async () => {
	let d = wd!;
	await pair(d);
	await d.quit();
	wd = null;
	await server.stop();
	const started = Date.now();
	d = await launch();
	// The app opens the server's page at once; the token check alongside notices the server
	// is gone and brings the local page back with the offline view.
	await waitForText(d, 'view-offline', 'Can’t reach');
	expect(Date.now() - started).toBeLessThan(10_000); // no hanging on network timeouts
	await server.start();
	await d.findElement(By.id('retry')).click();
	await onLibe(d);
});

const phase = (d: WebDriver) =>
	d.findElement(By.css('[data-phase]')).then((el) => el.getAttribute('data-phase'));
async function waitForPhase(d: WebDriver, kind: string) {
	const status = () => d.findElement(By.css('[data-phase]')).getText();
	await d
		.wait(async () => (await phase(d)) === kind, 30_000)
		.catch(async () => {
			throw new Error(`update phase ${kind} expected, got ${await phase(d)}: ${await status()}`);
		});
	return status();
}
const trackRadio = (d: WebDriver, track: 'stable' | 'nightly') =>
	d.findElement(By.css(`input[name=update-track][value=${track}]`));

test('Settings → Desktop app: the update is downloaded and verified; the track persists', async () => {
	const d = wd!; // paired and on Home (previous test)
	await desktopSettings(d);
	expect(await d.findElement(By.css('[data-testid=app-version]')).getText()).toBe(
		`libe ${APP_VERSION}`
	);
	expect(await trackRadio(d, 'stable').isSelected()).toBe(true);

	await d.findElement(By.xpath('//button[contains(., "Check for updates")]')).click();
	expect(await waitForPhase(d, 'ready')).toContain('libe 9.9.9 is ready');

	// Switching to Nightly drops the stable download and fetches the nightly build.
	await d.findElement(By.xpath('//label[contains(., "Nightly")]')).click();
	expect(await waitForPhase(d, 'ready')).toContain(`libe ${RELEASES.nightly} is ready`);
	const saved = `${STATE}config/app.libe.desktop/updates.json`;
	expect(JSON.parse(readFileSync(saved, 'utf8'))).toEqual({ track: 'nightly' });

	const restarted = await launch();
	await onLibe(restarted);
	await desktopSettings(restarted);
	expect(await trackRadio(restarted, 'nightly').isSelected()).toBe(true);
});

test('an update whose signature does not verify is rejected', async () => {
	const d = wd!;
	tampered.add('stable');
	try {
		await desktopSettings(d);
		await d.findElement(By.xpath('//label[contains(., "Stable")]')).click();
		expect(await waitForPhase(d, 'failed')).toContain('Downloading libe 9.9.9 failed');
		expect(await d.findElements(By.css('[data-phase] button'))).toHaveLength(0); // no install
	} finally {
		tampered.delete('stable');
	}
});

test('Ctrl+R reloads and Ctrl+Q quits — on libe’s pages and on the pairing page', async () => {
	let d = await launch(); // paired (previous tests)
	await onLibe(d);
	await expectCtrlRReloads(d);
	await onLibe(d);
	expect(appRunning()).toBe(true);
	await quitWithCtrlQ(d);
	expect(existsSync(CREDS)).toBe(true); // quitting is not unpairing

	rmSync(CREDS); // → the bundled pairing page on the next start
	d = await launch();
	await visible(d, 'view-pair');
	await expectCtrlRReloads(d);
	await visible(d, 'view-pair');
	await quitWithCtrlQ(d);
	await d.quit().catch(() => {}); // the app is gone already
	wd = null;
});

/** Calls a Tauri command from the current page → `{ ok }` or `{ err }` (the rejection's text). */
const invoke = (d: WebDriver, cmd: string, args: Record<string, unknown> = {}) =>
	d.executeAsyncScript<{ ok?: Record<string, unknown>; err?: string }>(
		`const done = arguments[arguments.length - 1];
		window.__TAURI_INTERNALS__.invoke(arguments[0], arguments[1]).then(
			(ok) => done({ ok }),
			(err) => done({ err: String(err) })
		);`,
		cmd,
		args
	);

test('a Nix build never updates itself; Settings points to the flake input instead', async () => {
	// Same debug binary, run as a Nix build (`LIBE_DISTRIBUTION` is a compile-time marker in
	// release builds; debug builds also read it at runtime).
	nixDriver = await startDriver(DRIVER_PORT + 2, { ...driverEnv, LIBE_DISTRIBUTION: 'nix' });
	const d = await launch(DRIVER_PORT + 2);
	await visible(d, 'view-pair'); // the previous test removed the credentials
	const server = await d.findElement(By.id('server'));
	await server.clear();
	await server.sendKeys(BASE);
	await pair(d, 'Tauri nix');
	await desktopSettings(d);

	const managed = await d.findElement(By.css('[data-testid=managed-by-nix]'));
	expect(await managed.getText()).toContain('nix flake update libe');
	expect(await d.findElements(By.css('input[name=update-track]'))).toHaveLength(0);
	expect(await d.findElements(By.xpath('//button[contains(., "Check for updates")]'))).toHaveLength(
		0
	);

	// The commands refuse as well (an older server's Settings page still offers them): a check
	// never starts, the track can't change.
	const checked = await invoke(d, 'update_check');
	expect(checked.ok).toMatchObject({
		managedBy: 'nix',
		phase: { kind: 'unavailable', code: 'nixManaged' }
	});
	expect(await invoke(d, 'update_set_track', { track: 'stable' })).toEqual({
		err: 'Updates of this app are managed by Nix.'
	});
	await d.quit();
	wd = null;
});
