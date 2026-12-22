/**
 * Project conventions as code (`bun run test`, via conventions.test.ts). A rule's `fix` text is
 * the documentation: it shows up exactly when the rule is broken, so it needs no copy in
 * AGENTS.md. Add a rule here instead of writing a sentence there.
 *
 * Each rule needs a `bad` and a `good` sample; the test proves it catches the one and passes
 * the other, so a rule can't silently stop matching. `exempt` lists files with a reason.
 */
import { parse } from 'svelte/compiler';

export interface Rule {
	id: string;
	fix: string;
	/** Which repository paths the rule reads. */
	applies: (path: string) => boolean;
	/** Offending snippets with their line numbers. */
	find: (source: string, path: string) => Hit[];
	exempt?: Record<string, string>;
	bad: { path: string; source: string };
	good: { path: string; source: string };
}

export interface Hit {
	line: number;
	text: string;
}

const lineOf = (source: string, index: number) => source.slice(0, index).split('\n').length;

/** Comments blanked out (newlines kept, so line numbers survive). */
export function stripComments(source: string): string {
	return source.replace(
		/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(^|[^:"'`\\/])\/\/[^\n]*/g,
		(m, lead: string | undefined) =>
			(lead ?? '') + m.slice((lead ?? '').length).replace(/[^\n]/g, ' ')
	);
}

function matches(re: RegExp) {
	return (source: string): Hit[] =>
		[...stripComments(source).matchAll(new RegExp(re.source, re.flags.replace('g', '') + 'g'))].map(
			(m) => ({ line: lineOf(source, m.index), text: m[0].trim().slice(0, 80) })
		);
}

const isTest = (p: string) => p.endsWith('.test.ts');
const isCode = (p: string) => /\.(ts|js|svelte)$/.test(p);
const app = (p: string) => p.startsWith('src/') && isCode(p) && !isTest(p);
const anyCode = (p: string) => /^(src|e2e|scripts)\//.test(p) && isCode(p);
const serverCode = (p: string) =>
	app(p) &&
	(p.startsWith('src/lib/server/') ||
		p === 'src/hooks.server.ts' ||
		/^src\/routes\/.*\+(page|layout)?\.?server\.ts$/.test(p));

/** Style rules look at stylesheets and `<style>` blocks only. */
function css(source: string, path: string): string {
	if (path.endsWith('.css')) return source;
	let out = source.replace(/[^\n]/g, ' ');
	for (const m of source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
		const start = m.index + m[0].indexOf(m[1]!);
		out = out.slice(0, start) + m[1] + out.slice(start + m[1]!.length);
	}
	return out;
}
const styled = (p: string) => p.startsWith('src/') && /\.(css|svelte)$/.test(p);
const inCss = (re: RegExp) => (source: string, path: string) => matches(re)(css(source, path));

/** Literal words in markup: text nodes and the attributes people read. */
function untranslated(source: string): Hit[] {
	const hits: Hit[] = [];
	const allowed = /^(libe|· libe|Esc|hex|channel\/(stable|nightly)|nix flake update libe)$/;
	const check = (text: string, start: number) => {
		const t = text.trim();
		if (/\p{L}{2,}/u.test(t) && !allowed.test(t))
			hits.push({ line: lineOf(source, start), text: t.slice(0, 60) });
	};
	const walk = (node: any): void => {
		if (!node || typeof node !== 'object') return;
		if (Array.isArray(node)) return node.forEach(walk);
		if (node.type === 'Text') check(node.data, node.start);
		for (const a of node.attributes ?? []) {
			if (a.type !== 'Attribute' || !/^(aria-label|placeholder|title|alt)$/.test(a.name)) continue;
			for (const v of Array.isArray(a.value) ? a.value : [])
				if (v.type === 'Text') check(v.data, v.start);
		}
		for (const k of ['nodes', 'fragment', 'consequent', 'alternate', 'body', 'fallback'])
			walk(node[k]);
		for (const k of ['pending', 'then', 'catch']) walk(node[k]);
	};
	walk(parse(source, { modern: true }).fragment);
	return hits;
}

export const RULES: Rule[] = [
	{
		id: 'imports-lib-alias',
		fix: 'Import with `#lib/…` (Kit 3 subpath imports); `$lib` is not used here.',
		applies: anyCode,
		find: matches(/from\s+['"]\$lib[/'"]/),
		exempt: { 'scripts/conventions.ts': 'the rule’s own samples' },
		bad: { path: 'src/lib/a.ts', source: "import x from '$lib/x.ts';" },
		good: { path: 'src/lib/a.ts', source: "import x from '#lib/x.ts';" }
	},
	{
		id: 'imports-extension',
		fix: 'Relative and `#lib/` imports carry the file extension (`.ts`, `.svelte`); only `./$types` goes without.',
		applies: anyCode,
		find: matches(
			/from\s+['"](?:#lib\/|\.\.?\/)(?![^'"]*(?:\.(?:ts|js|svelte|css|json|svg|png|woff2)(?:\?[\w-]+)?|\$types)['"])[^'"]*['"]/
		),
		exempt: { 'scripts/conventions.ts': 'the rule’s own samples' },
		bad: { path: 'src/lib/a.ts', source: "import { x } from './dates';" },
		good: { path: 'src/lib/a.ts', source: "import { x } from './dates.ts';" }
	},
	{
		id: 'kit3-modules',
		fix: 'Kit 3: `browser`/`dev` come from `$app/env`, page state from `$app/state`, env vars from `$app/env/private|public` (declared in src/env.ts). No stores.',
		applies: app,
		find: matches(/from\s+['"](\$app\/(environment|stores)|\$env\/[^'"]*|svelte\/store)['"]/),
		bad: { path: 'src/lib/a.ts', source: "import { page } from '$app/stores';" },
		good: { path: 'src/lib/a.ts', source: "import { page } from '$app/state';" }
	},
	{
		id: 'kit3-navigation-options',
		fix: 'Kit 3 keeps scroll and focus with `reset: false` (`goto`) or `data-sveltekit-reset="false"` (links); `noScroll`/`keepFocus` and `data-sveltekit-noscroll|keepfocus` are gone and silently ignored.',
		applies: app,
		find: matches(/data-sveltekit-(?:noscroll|keepfocus)\b|\b(?:noScroll|keepFocus)\s*:/),
		bad: {
			path: 'src/routes/a.svelte',
			source: '<a href="?all=1" data-sveltekit-noscroll>More</a>'
		},
		good: {
			path: 'src/routes/a.svelte',
			source: '<a href="?all=1" data-sveltekit-reset="false">More</a>'
		}
	},
	{
		id: 'env-declared',
		fix: 'Declare the variable in src/env.ts and import it from `$app/env/private`.',
		applies: app,
		find: matches(/process\.env\b/),
		bad: { path: 'src/lib/server/a.ts', source: 'const x = process.env.SECRET;' },
		good: { path: 'src/lib/server/a.ts', source: "import { SECRET } from '$app/env/private';" }
	},
	{
		id: 'server-logging',
		fix: 'Use `log.error/warn/info/debug` from `#lib/server/log.ts`.',
		applies: serverCode,
		find: matches(/\bconsole\.\w+\(/),
		exempt: { 'src/lib/server/log.ts': 'the logger itself' },
		bad: { path: 'src/lib/server/a.ts', source: 'console.log(1);' },
		good: { path: 'src/lib/server/a.ts', source: "log.info('x');" }
	},
	{
		id: 'server-outbound',
		fix: 'Server requests to stored URLs go through `safeFetch` (`server/outbound.ts`, SSRF guard).',
		applies: serverCode,
		find: matches(/(?<![.\w])fetch\(/),
		exempt: {
			'src/lib/server/outbound.ts': 'safeFetch itself',
			'src/lib/server/push.ts': 'push endpoints are allowlisted in #lib/push.ts'
		},
		bad: { path: 'src/lib/server/a.ts', source: 'await fetch(url);' },
		good: { path: 'src/lib/server/a.ts', source: 'await safeFetch(url);' }
	},
	{
		id: 'routes-no-db',
		fix: 'Routes don’t query the database: put the query in `src/lib/server/<feature>.ts`.',
		applies: (p) => app(p) && p.startsWith('src/routes/'),
		find: matches(
			/import\s+(?!type\b)[^;'"]*from\s+['"](#lib\/server\/db\/[^'"]*|drizzle-orm[^'"]*)['"]/
		),
		exempt: { 'src/routes/api/health/+server.ts': 'the database ping' },
		bad: { path: 'src/routes/a/+page.server.ts', source: "import { eq } from 'drizzle-orm';" },
		good: {
			path: 'src/routes/a/+page.server.ts',
			source: "import { listDayTasks } from '#lib/server/tasks.ts';"
		}
	},
	{
		id: 'occurrences-ensured',
		fix: 'A load that lists a day’s tasks must `await ensureOccurrences(from, to, today)` first, or repeating tasks are missing.',
		applies: (p) => app(p) && p.startsWith('src/routes/'),
		find: (s) =>
			/\b(listDayTasks|listWeekTasks)\(/.test(s) && !/\bensureOccurrences(Once)?\(/.test(s)
				? matches(/\b(listDayTasks|listWeekTasks)\(/)(s)
				: [],
		bad: { path: 'src/routes/a/+page.server.ts', source: 'await listDayTasks(d, k);' },
		good: {
			path: 'src/routes/a/+page.server.ts',
			source: 'await ensureOccurrences(d, d, d);\nawait listDayTasks(d, k);'
		}
	},
	{
		id: 'sessions-owner',
		fix: 'Only server/timer.ts and server/sessions.ts write sessions and pomodoro runs; call them, so every change is broadcast.',
		applies: serverCode,
		find: matches(/\.(insert|update|delete)\((sessions|pomodoroRuns)\)/),
		exempt: { 'src/lib/server/timer.ts': 'owner', 'src/lib/server/sessions.ts': 'owner' },
		bad: { path: 'src/lib/server/a.ts', source: 'await db.delete(sessions);' },
		good: { path: 'src/lib/server/a.ts', source: 'await deleteSession(id);' }
	},
	{
		id: 'delete-broadcasts-timer',
		fix: 'Deleting tasks or quests cascades to sessions: call `broadcastTimer()` afterwards.',
		applies: serverCode,
		find: (s) => (/\bbroadcastTimer\b/.test(s) ? [] : matches(/\.delete\((tasks|quests)\)/)(s)),
		exempt: {
			'src/lib/server/recurrence.ts':
				'stopRepeating deletes only occurrences without sessions or runs'
		},
		bad: { path: 'src/lib/server/a.ts', source: 'await db.delete(tasks);' },
		good: { path: 'src/lib/server/a.ts', source: 'await db.delete(tasks);\nbroadcastTimer();' }
	},
	{
		id: 'devices-owner',
		fix: 'Change devices through server/devices.ts (`revokeDevice()` also closes streams and drops push subscriptions).',
		applies: serverCode,
		find: matches(/\.(insert|update|delete)\(devices\)/),
		exempt: { 'src/lib/server/devices.ts': 'owner' },
		bad: { path: 'src/lib/server/a.ts', source: 'await db.update(devices);' },
		good: { path: 'src/lib/server/a.ts', source: 'await revokeDevice(id);' }
	},
	{
		id: 'tauri-bridge',
		fix: 'Only `#lib/desktop.ts` talks to Tauri; use `desktopApp()`.',
		applies: app,
		find: matches(/__TAURI|@tauri-apps\//),
		exempt: { 'src/lib/desktop.ts': 'the bridge' },
		bad: { path: 'src/lib/a.ts', source: 'window.__TAURI__.core;' },
		good: { path: 'src/lib/a.ts', source: 'desktopApp();' }
	},
	{
		id: 'task-menu-edit',
		fix: 'Every task menu starts with `<EditTaskItem>`; add it next to `<DeleteTaskItem>`.',
		applies: (p) => app(p) && p.endsWith('.svelte'),
		find: (s) => (/<EditTaskItem\b/.test(s) ? [] : matches(/<DeleteTaskItem\b/)(s)),
		exempt: { 'src/lib/components/home/BacklogList.svelte': 'has a pencil button instead' },
		bad: { path: 'src/a.svelte', source: '<DeleteTaskItem />' },
		good: { path: 'src/a.svelte', source: '<EditTaskItem /><DeleteTaskItem />' }
	},
	{
		id: 'i18n-literal-text',
		fix: 'User-visible text comes from `useI18n()`; add the string to both `i18n/en.ts` and `i18n/de.ts`.',
		applies: (p) => app(p) && p.endsWith('.svelte'),
		find: untranslated,
		exempt: { 'src/routes/(app)/styleguide/+page.svelte': 'developer page' },
		bad: { path: 'src/a.svelte', source: '<button aria-label="Close">x</button>' },
		good: { path: 'src/a.svelte', source: '<button aria-label={t.close}>×</button>' }
	},
	{
		id: 'colour-tokens',
		fix: 'No colour literals outside tokens.css: use a token (add one with a value for dark and both light blocks).',
		applies: (p) => styled(p) && p !== 'src/lib/styles/tokens.css',
		find: inCss(/:[^;{}]*?(#[0-9a-fA-F]{3,8}\b|\b(rgb|rgba|hsl|hsla|oklch)\()/),
		bad: { path: 'src/a.svelte', source: '<style>a { color: #fff; }</style>' },
		good: { path: 'src/a.svelte', source: '<style>a { color: var(--text); }</style>' }
	},
	{
		id: 'accent-is-not-text',
		fix: 'The accent is too dark for text and icons on black: use `var(--accent-text)`.',
		applies: styled,
		find: inCss(/(?<![-\w])color:\s*var\(--accent\)/),
		bad: { path: 'src/a.svelte', source: '<style>a { color: var(--accent); }</style>' },
		good: { path: 'src/a.svelte', source: '<style>a { border-color: var(--accent); }</style>' }
	},
	{
		id: 'motion-tokens',
		fix: 'Transitions use the motion tokens (`--dur-*`, `--ease-*`) or `#lib/motion.ts`.',
		applies: (p) => styled(p) && p !== 'src/lib/styles/tokens.css',
		find: inCss(/transition(-duration)?:(?![^;{}]*\blinear\b)[^;{}]*?(?<![\w.-])\d*\.?\d+m?s\b/),
		exempt: { 'src/lib/styles/global.css': 'the reduced-motion override' },
		bad: { path: 'src/a.svelte', source: '<style>a { transition: color 200ms ease; }</style>' },
		good: {
			path: 'src/a.svelte',
			source: '<style>a { transition: color var(--dur-fast) ease; }</style>'
		}
	},
	{
		id: 'comment-width',
		fix: 'Wrap comment lines at 105 columns (Prettier wraps code, not comments).',
		applies: (p) => app(p),
		find: (s) =>
			s.split('\n').flatMap((l, i) => {
				const comment = /^\s*(\*|\/\/|\/\*|<!--)/.test(l) && !/https?:\/\//.test(l);
				return comment && l.replaceAll('\t', '  ').length > 105
					? [{ line: i + 1, text: l.trim().slice(0, 60) }]
					: [];
			}),
		bad: { path: 'src/lib/a.ts', source: `// ${'word '.repeat(30)}` },
		good: { path: 'src/lib/a.ts', source: '// short' }
	},
	{
		id: 'root-layout-no-url',
		fix: 'The root layout load must not read `url`: it would re-run on every navigation.',
		applies: (p) => p === 'src/routes/+layout.server.ts',
		find: matches(/\burl\.(pathname|search|searchParams|href|hash)\b/),
		bad: { path: 'src/routes/+layout.server.ts', source: 'const p = url.pathname;' },
		good: { path: 'src/routes/+layout.server.ts', source: 'export const load = () => 1;' }
	},
	{
		id: 'e2e-no-sleeps',
		fix: 'No fixed sleeps or `networkidle` (pages hold an SSE stream): use auto-waiting `expect`, `expect.poll`, `actionDone`, `gotoLive`.',
		applies: (p) => p.startsWith('e2e/specs/'),
		find: matches(/waitForTimeout\(|['"]networkidle['"]/),
		bad: { path: 'e2e/specs/a.spec.ts', source: 'await page.waitForTimeout(500);' },
		good: { path: 'e2e/specs/a.spec.ts', source: 'await expect(row).toBeVisible();' }
	},
	{
		id: 'e2e-time-zone',
		fix: "Use `TIME_ZONE` from '../support/env.ts': around midnight the suite runs in another zone.",
		applies: (p) => p.startsWith('e2e/specs/'),
		find: matches(/\bEurope\/Berlin\b/),
		bad: { path: 'e2e/specs/a.spec.ts', source: "sql`select now() at time zone 'Europe/Berlin'`;" },
		good: { path: 'e2e/specs/a.spec.ts', source: 'sql`select now() at time zone ${TIME_ZONE}`;' }
	},
	{
		id: 'e2e-fixtures',
		fix: "Specs import `test` from '../support/fixtures.ts' (database, API context, console guard).",
		applies: (p) => p.startsWith('e2e/specs/'),
		find: matches(/import\s*\{[^}]*\btest\b[^}]*\}\s*from\s*['"]@playwright\/test['"]/),
		bad: { path: 'e2e/specs/a.spec.ts', source: "import { test } from '@playwright/test';" },
		good: { path: 'e2e/specs/a.spec.ts', source: "import { test } from '../support/fixtures.ts';" }
	}
];

export function check(rule: Rule, path: string, source: string): string[] {
	if (!rule.applies(path) || rule.exempt?.[path]) return [];
	return rule.find(source, path).map((h) => `${path}:${h.line}  ${h.text}`);
}
