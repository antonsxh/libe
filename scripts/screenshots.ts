/**
 * The screenshots in docs/media (README and the website), from demo data:
 *
 *   bun run db:dev && bun run build
 *   bun scripts/screenshots.ts                # all of them
 *   bun scripts/screenshots.ts home-dark plan # some
 *
 * Recreates the database `libe_screenshots` next to the dev database (`SCREENSHOTS_DATABASE_URL`
 * names another server), migrates and seeds it (`scripts/seed.ts`) and stages today: a few tasks,
 * two of them done, 1.5 h logged, two time blocks that don't cross the now line, nothing overdue.
 * Then it starts the built server on :3141 and shoots the viewport with Playwright: desktop at
 * 2880 × 1800, iPhone at 1179 × 2556. Greeting and now line follow the clock: shoot in the evening.
 */
import { spawn, spawnSync } from 'node:child_process';
import { chromium, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import postgres from 'postgres';

/** Any database on the Postgres to use (`bun run db:dev`'s by default; `.env` may name another). */
const DEV_DB = process.env.SCREENSHOTS_DATABASE_URL ?? 'postgres://libe:libe@127.0.0.1:54330/libe';
const DB_NAME = 'libe_screenshots';
const DB_URL = Object.assign(new URL(DEV_DB), { pathname: `/${DB_NAME}` }).href;
const PORT = 3141;
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = 'screenshots-setup-secret';
const TZ = 'Europe/Berlin';
const OUT = new URL('../docs/media/', import.meta.url).pathname;
const SHOTS = [
	'home-dark',
	'home-light',
	'plan',
	'plan-light',
	'review',
	'review-light',
	'phone-home',
	'phone-review'
];

const wanted = process.argv.slice(2);
for (const name of wanted)
	if (!SHOTS.includes(name)) throw new Error(`Unknown screenshot ${name} (${SHOTS.join(', ')})`);
const want = (name: string) => !wanted.length || wanted.includes(name);

// ── Database ──────────────────────────────────────────────────────────────

const admin = postgres(DEV_DB, { max: 1, onnotice: () => {} });
await admin.unsafe(`drop database if exists ${DB_NAME} with (force)`);
await admin.unsafe(`create database ${DB_NAME}`);
await admin.end();

const env = { ...process.env, DATABASE_URL: DB_URL, TZ };
for (const script of ['scripts/migrate.ts', 'scripts/seed.ts']) {
	const run = spawnSync('bun', [script], { env, stdio: 'inherit' });
	if (run.status !== 0) throw new Error(`${script} failed`);
}

const wallNow = new Date(new Date().toLocaleString('en-US', { timeZone: TZ }));
const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (day: string, n: number) => {
	const d = new Date(`${day}T12:00:00`);
	d.setDate(d.getDate() + n);
	return isoDay(d);
};
const today = isoDay(wallNow);
/** Monday of next week. */
const nextWeek = addDays(today, 7 - ((wallNow.getDay() + 6) % 7));

const sql = postgres(DB_URL, { max: 1, onnotice: () => {} });
await stageToday();
await sql.end();

/** Turns the seed's week (relative to its Monday) into a calm, plausible "today". */
async function stageToday() {
	const at = (hm: string) => sql`(${`${today} ${hm}`}::timestamp at time zone ${TZ})`;
	const quest = async (name: string) =>
		(await sql`select id from quests where name = ${name}`)[0]!.id as string;
	const task = async (title: string) =>
		(await sql`select id from tasks where title = ${title}`)[0]!.id as string;

	await sql`update settings set display_name = 'Alex', avatar_color = 'teal', daily_goal_min = 120`;
	// Nothing overdue, and a full next week for the Plan shot on any weekday: open tasks move there.
	await sql`update tasks set day = day + 7 where day < ${nextWeek} and done_at is null`;
	for (const [name, title, offset, min] of [
		['Run a half marathon', 'Track intervals', 0, 45],
		['Keep learning', 'Pick next month’s books', 0, 20],
		['Launch my idea', 'Sketch the onboarding flow', 1, 60],
		['Write every week', 'Edit Sunday’s draft', 1, 40],
		['Launch my idea', 'Ask three friends for feedback', 3, 30],
		['Keep learning', 'Watch one talk, write three notes', 4, 45]
	] as const)
		await sql`insert into tasks (kind, quest_id, title, duration_min, day, sort_order)
			values ('quest', ${await quest(name)}, ${title}, ${min}, ${addDays(nextWeek, offset)}, 5)`;

	const easy = await task('Easy 5 km. Leave the headphones at home.');
	const map = await task('Map the ideas worth pursuing');
	const draft = await task("Draft this week's essay");
	const read = await task('Read a chapter a day, notes after');
	await sql`update tasks set day = ${today}, done_at = null, sort_order = 0 where id = ${easy}`;
	await sql`update tasks set day = ${today}, done_at = null, sort_order = 1 where id = ${map}`;
	await sql`insert into tasks (kind, title, duration_min, day, sort_order)
		values ('other', 'Pay the quarterly taxes', 30, ${today}, 2)`;
	await sql`update tasks set day = ${today}, done_at = ${at('10:05')}, sort_order = 3 where id = ${draft}`;
	await sql`update tasks set day = ${today}, done_at = ${at('11:10')}, sort_order = 4 where id = ${read}`;

	await sql`delete from sessions where started_at >= ${at('00:00')}`;
	await sql`insert into sessions (task_id, state, started_at, duration_min, ended_at, source) values
		(${draft}, 'completed', ${at('09:00')}, 60, ${at('10:00')}, 'focus'),
		(${read}, 'completed', ${at('10:35')}, 30, ${at('11:05')}, 'focus')`;

	// Two blocks a little after the now line (before it, late at night), never crossing it.
	const now = wallNow.getHours() * 60 + wallNow.getMinutes();
	let start = Math.ceil((now + 20) / 15) * 15;
	if (start + 165 > 1440) start = Math.floor((now - 185) / 15) * 15;
	await sql`delete from blocks`;
	await sql`insert into blocks (task_id, day, start_min, end_min) values
		(${easy}, ${today}, ${start}, ${start + 60}),
		(${map}, ${today}, ${start + 75}, ${start + 165})`;
}

// ── Server and browser ────────────────────────────────────────────────────

const server = spawn('bun', ['build/index.js'], {
	env: { ...env, LIBE_SETUP_SECRET: SECRET, ORIGIN: BASE, PORT: String(PORT), HOST: '127.0.0.1' },
	stdio: ['ignore', 'ignore', 'inherit']
});
let browser: Browser | undefined;
try {
	await waitForServer();
	browser = await chromium.launch();
	const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
	const iphone: BrowserContextOptions = {
		viewport: { width: 393, height: 852 },
		deviceScaleFactor: 3,
		isMobile: true,
		hasTouch: true,
		userAgent:
			'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
	};

	if (want('home-dark')) await shoot('home-dark', '/', desktop);
	if (want('home-light'))
		await shoot('home-light', '/', { ...desktop, colorScheme: 'light' }, 'light');
	// The whole week next to the backlog rail needs a little more than 1440 px.
	const wide = { viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1.8 };
	if (want('plan')) await shoot('plan', `/plan?week=${nextWeek}`, wide);
	if (want('plan-light'))
		await shoot('plan-light', `/plan?week=${nextWeek}`, { ...wide, colorScheme: 'light' }, 'light');
	if (want('review')) await shoot('review', '/review', desktop);
	// Last week: a whole week of hours, on whatever weekday this runs.
	if (want('review-light'))
		await shoot(
			'review-light',
			`/review?week=${addDays(nextWeek, -14)}`,
			{ ...desktop, colorScheme: 'light' },
			'light'
		);
	if (want('phone-home')) await shoot('phone-home', '/', iphone);
	if (want('phone-review'))
		await shoot('phone-review', '/review', iphone, 'dark', (page) =>
			page.getByRole('radio', { name: 'Quarter' }).click()
		);
} finally {
	await browser?.close();
	// SIGTERM waits for the open live streams to end; this server holds nothing worth keeping.
	server.kill('SIGKILL');
}

async function waitForServer() {
	for (let i = 0; i < 100; i++) {
		const ok = await fetch(`${BASE}/setup`).then(
			(r) => r.ok,
			() => false
		);
		if (ok) return;
		await Bun.sleep(100);
	}
	throw new Error('The server did not start (did you run `bun run build`?)');
}

/** One paired device per shot, so the "now paired" notice is gone after the first page. */
async function shoot(
	name: string,
	path: string,
	options: BrowserContextOptions,
	theme: 'dark' | 'light' = 'dark',
	prepare?: (page: Page) => Promise<unknown>
) {
	const context = await browser!.newContext({
		locale: 'en-US',
		timezoneId: TZ,
		colorScheme: 'dark',
		...options
	});
	const paired = await context.request.post(`${BASE}/setup`, {
		form: { secret: SECRET, name: 'Screenshots' },
		headers: { origin: BASE },
		maxRedirects: 0
	});
	if (paired.status() >= 400) throw new Error(`Pairing failed (${paired.status()})`);
	await context.addCookies([{ name: 'libe_theme', value: theme, url: BASE }]);
	const page = await context.newPage();
	await page.goto(BASE + path);
	const notice = page.getByRole('button', { name: /dismiss|close/i }).first();
	if (await notice.isVisible()) await notice.click();
	await prepare?.(page);
	// Fonts, the live stream's first update and any entrance motion.
	await page.evaluate(() => document.fonts.ready);
	await page.waitForTimeout(1000);
	await page.screenshot({ path: `${OUT}${name}.png` });
	await context.close();
	console.log(`docs/media/${name}.png`);
}
