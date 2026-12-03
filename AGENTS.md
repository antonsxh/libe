# libe — agent guide

Personal quest/time planner. Read this file fully before changing code. The milestone plan and
data model live in [`docs/ROADMAP.md`](docs/ROADMAP.md). The look is defined by the app itself:
match the existing pages, `/styleguide` and the tokens in `src/lib/styles/tokens.css`.

## Stack

- **Svelte 5 with runes only** (`$state`, `$derived`, `$effect`, `$props`). No legacy `export let`,
  no `$:`; avoid stores unless a value must cross unrelated components.
- **SvelteKit 3** (see "Kit 3 differences" below), adapter-node, run with **Bun**.
- **Drizzle ORM + Postgres** (postgres.js driver). Schema: `src/lib/server/db/schema.ts`.
- **Docker Compose**: `compose.yaml` (app + Postgres 17); the app image is published to
  `ghcr.io/antonsxh/libe` by the release pipeline (see "CI and releases").
- **No Tailwind, no shadcn, no UI kit.** Design tokens are CSS custom properties in
  `src/lib/styles/tokens.css`; components use Svelte-scoped `<style>`. Icons: `@lucide/svelte`.
- **Tauri 2** thin desktop client in `src-tauri/` (see `docs/TAURI.md`), auto-updating on a
  Stable/Nightly track (`src-tauri/src/updates.rs`); iPhone/iPad use the installable PWA. The
  server is the single source of truth.
- **Nix flake** (`flake.nix`, `nix/libe-desktop.nix`, `docs/NIXOS.md`): the desktop client
  only, for x86_64/aarch64 Linux, nixpkgs pinned to the stable NixOS branch in `flake.lock`;
  releases are cached on `libe.cachix.org` and followed via the `channel/stable|nightly`
  branches.

## Commands

Bun is on the `PATH` (CI uses the version pinned by `packageManager` in `package.json`).

| Command                   | What                                                        |
| ------------------------- | ----------------------------------------------------------- |
| `bun install`             | install deps                                                |
| `bun run dev`             | dev server (needs `DATABASE_URL`, see `.env`)               |
| `bun run check`           | svelte-check / TypeScript — **must be 0 errors**            |
| `bun run test`            | unit tests (`bun test`, `src/**/*.test.ts`, `scripts/`)     |
| `bun run lint`            | prettier check (`bun run format` to fix)                    |
| `bun run build`           | production build into `build/`                              |
| `bun run db:generate`     | create a SQL migration from `schema.ts` changes             |
| `bun run db:migrate`      | apply migrations (`scripts/migrate.ts`)                     |
| `bun run db:seed`         | demo data (only if `quests` is empty)                       |
| `bun run db:dev`          | local Postgres 17 without Docker (see below)                |
| `docker compose up`       | full stack on http://localhost:3000                         |
| `bun run tauri:dev`       | desktop app (debug); `tauri:build` = installers             |
| `bun run test:e2e`        | browser e2e suite, desktop (see "End-to-end tests")         |
| `bun run test:e2e:mobile` | the same suite's `@mobile` tests on iPhone + iPad emulation |
| `bun run test:tauri`      | Tauri app e2e (debug build, tauri-driver, `xvfb-run`; slow) |
| `bun scripts/release.ts`  | release planning / `set-version` (see docs/RELEASING.md)    |
| `nix build .#desktop`     | NixOS package of the desktop app (needs Nix; CI runs it)    |
| `bun scripts/contrast.ts` | palette report: WCAG contrast, quest colours vs accent      |
| `bun scripts/icons.ts`    | regenerate favicons, PWA/Apple and desktop icons from logo  |

### Database without Docker

This dev machine has no Docker. `scripts/dev-db.sh` runs a **real Postgres 17** from prebuilt
binaries (installed once into `~/.cache/libe-pg`, Linux x64):

```sh
bun run db:dev            # = scripts/dev-db.sh start  (stop | status | reset)
export DATABASE_URL=postgres://libe:libe@127.0.0.1:54330/libe
bun run db:migrate && bun run db:seed && bun run dev
```

Every page needs a **paired device**: open `/setup` and enter `LIBE_SETUP_SECRET` (in `.env`,
`dev-setup-secret` locally). The seed creates no devices.

Do **not** use PGlite / pglite-socket as the dev database: it shares one session across all
connections and blocks them during a transaction. postgres.js loads enum type info lazily over a
second connection, so any transaction whose first enum parameter is new deadlocks (hangs ~60 s,
then `CONNECTION_CLOSED`). That is a PGlite artefact, not an app bug.

## Kit 3 differences (important — training data is mostly Kit 2)

- Kit config lives in **`vite.config.ts`** inside `sveltekit({...})`. There is no `svelte.config.js`.
- Use **`#lib/...` subpath imports with explicit file extensions**:
  `import { db } from '#lib/server/db/index.ts'`, `import Button from '#lib/components/Button.svelte'`.
  Do **not** use `$lib`. Relative imports also need extensions (`'./schema.ts'`).
- Env vars are declared in **`src/env.ts`** via `defineEnvVars` and imported from
  **`$app/env/private`** / `$app/env/public`. Add new vars there. Current: `DATABASE_URL`,
  `LIBE_SETUP_SECRET` (≥ 12 chars; unset = `/setup` disabled; the UI calls it "server
  password"), `LIBE_CALENDAR_ALLOW_PRIVATE` (`true` = subscribed calendars may be fetched
  from private/loopback addresses; off by default), `LIBE_WEBHOOK_ALLOW_PRIVATE` (`true` =
  Labs webhooks may go to private/loopback addresses and plain http), `LIBE_LOG_LEVEL` (`error|warn|info|debug`, default `info`), `LIBE_PUSH_TEST_ENDPOINT_ORIGIN`
  (e2e only: one loopback origin push subscriptions may use; unset in production). adapter-node reads `ORIGIN`,
  `PROTOCOL_HEADER`, `ADDRESS_HEADER`, `XFF_DEPTH`, `PORT`, `HOST` itself.
- Kit 3 CSRF: non-GET requests that are form-encoded **or have no body/content-type** must come
  from the same `Origin`. Client `fetch` mutations send JSON (`content-type: application/json`).
- `browser`, `dev`, `building` come from **`$app/env`**. Page state from **`$app/state`** (`page.url`, …).
- Generated types: `import type { PageProps, PageServerLoad, Actions } from './$types'`.
- **Form submissions land on the action URL minus `/name`** (enhanced _and_ native). A bare
  `action="?/add"` drops the page's query (`?week=`, `?q=`, `?hideDone=`) and navigates away,
  and — being pathless — resolves against the _document_ URL, which a history Back changes
  before Kit swaps the page (a tap in that window posted to the next route: 405, error page).
  Every page form uses `action={formAction('add')}` (`#lib/form-action.ts`: the rendering
  route's path + its query; `route-conventions.test.ts` rejects a bare `?/name`).
- **Every page and error page sets its own `<title>`**: Svelte assigns `document.title` and
  never restores it on unmount, so an untitled page kept the previous page's title (guarded by
  `route-conventions.test.ts`).
- `goto` options: `{ reset: false }` keeps scroll/focus (no `noScroll`/`keepFocus`), `replace`
  instead of `replaceState`; links use `data-sveltekit-reset="false"`.

## Code conventions

- **Server is the source of truth.** Read in `+page.server.ts` `load`, write via **form actions**
  (progressive enhancement with `use:enhance`) or JSON endpoints under `src/routes/api/**`
  (needed for SSE/Tauri). Validate all input on the server. No client-side DB or local-only state for data
  — the one exception is the optimistic overlay below, which holds pending _changes_, never data.
- **Optimistic task mutations** (the owner's choice: a tap must never wait for the server):
  check, add, ↑/↓, move (day, backlog, Plan drag & drop, overdue → today/tomorrow), delete and
  edit change the list on the tap; the request runs in the background. Pure rules in
  `#lib/optimistic.ts` (`TaskMutation`, `ScopedList` membership = the server queries' rules,
  `applyMutations`, `addMutation`), the page shapes in `#lib/optimistic-views.ts`
  (`overlayHome`, `overlayPlan`), the store in `#lib/pending.svelte.ts` (context from the root
  layout, `usePending()`): `pending.enhance(mutations, opts)` wraps a form's `use:enhance`
  (no-JS forms still post), `pending.run` a JSON request (the edit dialog's `PATCH`). Pages show
  `$derived(overlayX(data, pending.active(data.seq)))` and `prune(data.seq)`. The server stays
  the source of truth: every task action answers `{ seq }` (`stampedAll` / `bumpSeq`,
  `server/data-seq.ts`, after the commit) and Home's/Plan's `load` return `seq` (read before
  the first query); an entry is dropped once data with `seq ≥` its own is on screen (so no
  flicker while the refresh is on its way, and an older refresh can't undo it), or rolled back
  when the server refuses (the row returns, `PendingNotice` says so). Requests go out one at a
  time, in tap order (`turn`); a refresh follows only the last queued answer. Only input the
  shared rules accept is optimistic (`validateTaskTitle`, `validateTaskEdit`, …); a delete of a
  task with time (`TaskWithQuest.hasTime`) waits for the server's question. An added row has a
  `tmp-` id (inert) until the answer's `id` swaps in (`keyOf` keeps its `{#each}` key). Toggle
  forms post the wanted state (`done=1|0`), never "flip". New task mutations follow this pattern.
- Server-only code goes in `src/lib/server/**`. Put data access for a feature in
  `src/lib/server/<feature>.ts` (e.g. `quests.ts`) rather than inline in routes.
- **Days** are ISO strings `YYYY-MM-DD` (`date` columns). Use helpers in `src/lib/dates.ts`
  (`todayISO`, `weekDays`, `startOfWeek`, …). Weeks start Monday. Server "today" uses `TZ`.
- Minutes-of-day (`start_min`, `end_min`) are 0‥1440. Timestamps are `timestamptz` → `Date`.
- Ordering: the TS property `order` maps to the column `sort_order`; sort ascending.
- Quest colours: store a key from `QUEST_COLORS` (`src/lib/quest-colors.ts`), render with
  `questColorVar(key)` → `var(--quest-<key>)`. Tasks of kind `other` use `slate`.
- Keep components small; shared ones in `src/lib/components/`, feature-specific ones in
  `src/lib/components/<feature>/`. Use `type Props = {...}; let {...}: Props = $props()`.
  Task-list pieces live in `components/tasks/` (`TaskAddForm`, `QuestPicker`, `QuestFilter`,
  `OverdueList`, `DeleteTaskItem`), Plan's in `components/plan/` (`PlanRow`, `PlanColumn`, `BacklogColumn`,
  `drag.svelte.ts`); their shared form actions
  (toggle, ↑/↓, backlog, delete, `overdueTo`, `addTaskAction` factory) in
  `src/lib/server/task-actions.ts`. **Deleting a task with logged time** (sessions cascade) needs
  `confirm=1` (`deleteTaskGuarded`, 409 `confirmDelete` + `loggedMin` otherwise); every delete
  button is `DeleteTaskItem`, which asks after that answer. Add rows have one **Add** button: Enter/Add append at the
  bottom, Shift+Enter adds at the top (no visible Top/Bottom). The add row (`TaskAddForm row`) reads like
  a task row: folded "+ placeholder" (the whole row, "+" included, focuses the title); in use, the
  quest picker's circle (`QuestPicker circle`, the quest colour) replaces the "+" and repeat ·
  duration · Add sit on a line under the title. No add row may need a quest that
  can't exist: every picker offers "Other" (`otherOption`; without open quests it is the only
  choice), and Home without open quests also shows `FirstQuestCard` (creates one in a dialog
  via the shared `createQuestAction`, `server/quest-actions.ts`).
- **Edit task**: every task ⋯ menu starts with `EditTaskItem` ("Edit…"; Home's backlog sheet has
  a pencil button); it sets `timer.editTarget`, and the one app-wide `EditTaskDialog` (root
  layout, like Log time) loads `GET /api/tasks/[id]` and saves with `PATCH /api/tasks/[id]`
  (title, quest or Other, minutes, and the notes — always visible, a multi-line row that grows
  with its text; no disclosure). Pure rules `#lib/task-edit.ts`
  (`validateTaskEdit` → `ErrorCode`s), data `updateTask` (`server/tasks.ts`): a changed list puts
  the task at the bottom of its new list; closed/unknown quests are rejected. New task menus
  include `EditTaskItem`.
- **Home is one list** (O3a, `components/home/`): header (greeting, large date, one meta line:
  logged today · this week (not on phones) · `StreakStatus`), `NextUpCard`, the
  `OverdueGroup` (overdue tasks as rows above Today: 3 + "Show N more", "All to today"),
  — or, once today had tasks and none (nor any overdue task) is open, the **All done** card
  (`AllDoneCard`: a `--success` check that pops once, "N tasks · X logged · daily goal reached",
  "Plan tomorrow ›"; rule `isAllDone` in `#lib/next-up.ts` on the load's unfiltered `dayCounts`),
  `TodayList` — quest work and Other in **one** inset grouped list (`mergeDayLists`,
  `#lib/ordering.ts`: open quest work, open Other, then the done ones; the two stored lists keep
  their own `sort_order`, ↑/↓ never cross them) of `TodayRow`s (actions in the row's ⋯) and
  **one** add row (`TaskAddForm row`, action `add`: a quest or Other). The side column (wider
  than 1000px) holds the Backlog row (`GroupedNavRow` → sheet with `BacklogList`) and
  `DayPlanCard` (the `DayTimeline` around now, `nowWindow`, "Whole day" in place); narrower,
  both are rows under the list and the daily plan opens as a sheet (whole day, `dayWindow`).
  `?backlog=1` (`BACKLOG_HREF`, `#lib/nav.ts`; the palette's target for a backlog task) opens
  the Backlog sheet and is dropped from the URL again.
- **Quest dialog** (`components/quests/QuestForm.svelte`, in `Dialog`): name + colour as
  grouped rows; icon, description and weekly budget behind **More options** — a native
  `<details>` (works without JS; folded fields still submit), open when the quest has any of
  them set (`hasQuestExtras`, `#lib/quest-form.ts`) or one failed validation. The emoji choice
  opens on tap (nested `<details>`). One primary button (Create quest / Save), no Cancel.
- **Empty states**: a page with nothing to show renders `EmptyState.svelte` — one symbol,
  one sentence, one action (link or button) — instead of its structure full of zeros
  (Review/Calendar/Plan weeks, Quests). Keep the navigation (week nav, backlog) and check the
  real data condition: partial data (e.g. only "Other" time) is not empty.
- **Wording**: one word per thing — "Other" / „Sonstiges“ for tasks without a quest; numbers in
  words where there is room ("3 days in a row", "7 in backlog"); hints only while they help
  (e.g. `streakHint` in `#lib/streak.ts`).
- **Time blocks**: `sharedBlockActions` (`server/block-actions.ts`: `block`, `blockUpdate`, `blockDelete`, form field `day`) are registered on Home, Plan and Calendar; `BlockDialog` (Day field when `editor.day` is set) opens from Home's/Plan's task ⋯ "Time-block…" and from a planned block in the Calendar (an entry lying over one leaves a strip free at its right, `.over-plan`, so it stays tappable). In the Calendar ("Show plan") planned blocks are also dragged: moved (also to another day) or resized at the lower edge — a mouse drags at once, a finger after press-and-hold (so scrolling and the day swipe keep working), Escape cancels; rules `#lib/block-drag.ts` (15-min snap), pointer plumbing `#lib/block-drag-gesture.ts`, saved through the same `blockUpdate` action; the dialog stays the tap/keyboard equivalent of every drag. An existing block's dialog offers **Log as planned** once the block has begun: `POST /api/sessions {blockId}` (`server/planned-log.ts`, rule `plannedLogSpan`: up to now at most), refused (409) when the task already has time logged within the block; `GET /api/sessions?blockId=` tells the dialog what it would do. Subscribed feed events are drawn read-only in `DayTimeline` (`feedEvents`).
- **Command palette** (⌘K / Ctrl+K, the nav search button): `components/palette/CommandPalette.svelte`
  (rendered by `AppNav`); pages/actions are filtered on the client, quests/tasks come from
  `GET /api/search?q=` (`server/search.ts`, escaped `ILIKE`); pure matching/ranking/targets/↑↓
  logic in `#lib/palette.ts`. "Add task: ‹text›" posts to `POST /api/tasks` (`text @quest`, `#lib/quick-add.ts`; an exact
  quest name beats a prefix). It is never preselected while the search is still out, and the
  palette closes only once the task exists (else the text stays, with the reason). Without a
  timer, "Log time…" sets `timer.logTarget = { id: null }`: the app-wide `LogTimeDialog` then
  starts with the Calendar's `TaskPicker` (`GET /api/tasks?day=`). New palette actions reuse existing flows (`useTimer()`), never
  local state. Open it synchronously from the tap (iOS keyboard).
- **Profile** (display name, avatar colour, avatar emoji) and the **daily goal** are global and
  live in the single `settings` row; `hooks.server.ts` loads them with the language
  (`getRequestSettings`) for paired devices only → `locals.profile` / `locals.dailyGoalMin` →
  root layout data `profile` / `dailyGoalMin` (null on public pages — never render the
  owner's name there). Pure rules in `#lib/profile.ts` (`normalizeDisplayName`,
  `parseAvatarEmoji`, `initials`, `greetingPart`) and `#lib/daily-goal.ts`; show people with
  `Avatar.svelte` (emoji, initials or a neutral icon — no ring), pick colours with
  `ColorSwatches.svelte`, single emojis with `EmojiPicker.svelte`. Edit links: `PROFILE_HREF`
  (`/settings?section=profile`), `GOAL_HREF` (`/settings?section=goal`). Use the name only as a vocative
  ("Nice work, Anton"), never in the genitive.
- **Settings** (AB1, `routes/(app)/settings`, pieces in `components/settings/`): phones
  (≤ 720px) show one large title and inset grouped sections like iOS Settings — the profile
  row, "Your day" (Daily goal, Rest days), "Focus" (Pomodoro, the Auto-start switch), "Calendars"
  (subscribed ICS feeds + "Add calendar"), "This device" (Notifications switch, Appearance, Language), "Devices" (rows + "Pair a device"), "Labs"
  (see below), and "Desktop app" only inside the app; rows show the current value and open a `Dialog` sheet with the
  editor. Wider screens show macOS System Settings: a sidebar (profile on top, then the
  sections with their tiles, the selected one on `--sidebar-active-bg`) and the section's
  editors inline. The section is `?section=` (`#lib/settings-sections.ts`: `requestedSection`,
  `settingsHref`; client-only, `load` never reads it; old `#profile` / `#goal` / `#streak`
  anchors are rewritten to it; on phones a section link opens its sheet). One tree is
  server-rendered for both layouts (CSS picks); after hydration only the current layout stays
  mounted, so every field exists once. Rows use coloured iOS symbol tiles: `GroupedNavRow`'s
  `tile` / `SettingsTile` with the role tokens `--tile-*` (never a literal colour); switches
  are `Switch.svelte` (`role="switch"`, `--switch-*`).
- **Autosave — no Save buttons in Settings**: every editor is a form action with
  `use:enhance={save.enhance} {@attach save.form}` from `createAutosave()`
  (`#lib/autosave.svelte.ts`, queue in `#lib/autosave.ts`): choices, checklists and switches
  save on `change`, text/number fields when committed (blur or Enter, never per keystroke, the
  same values never twice), saves of one form never overlap (a change during a save resends
  the form once it answers). The server rules stay the only validation (`novalidate`): a
  rejected value comes back as the action's `form`, the field shows the inline error, nothing
  is saved. A step that is not a value yet is skipped (`skip`: "Custom duration…", "Emoji"
  without an emoji). Feedback is quiet: the row's value, the tick, `SaveStatus`
  ("Saving…"/"Saved", a live region). Without JS each form shows a small Save button until the
  page runs (`NoJsSave`). New settings follow the same pattern.
- **Quest detail** (AB2, `routes/(app)/quests/[id]`): a toolbar ("‹ Quests", Edit → the
  quest dialog, the shared `updateQuestAction`), the emoji in a tile tinted with the quest
  colour and the name as the white large title, a summary card (this week / budget with a bar
  in the quest colour, this quarter · % of target — `questSummary`, `#lib/quest-detail.ts`;
  hours from `questDetailTime`, `server/stats.ts`), then Backlog and Scheduled as inset
  grouped lists of `QuestTaskRow`s (round check in the quest colour; ↑/↓, Today, Tomorrow,
  Delete in the backlog row's ⋯; the add row last). Scheduled rows say "planned"/"logged".
  The column is `--detail-col` wide.
- **Focus setup** (AB2, `/focus` without a running timer): a toolbar (‹ back, the Pomodoro
  settings icon), "What are you working on?", the mode as a `SegmentedControl`, the tasks as
  `GroupedList` choices with `optionRow` (Today — quest work then Other — and Backlog; title
  over "quest · N min planned"), the duration as a segmented control 25 · 45 · 60 · 90 · Open ·
  Other… (`#lib/focus-setup.ts`: the task's plan is preselected, "Other…" unfolds a minutes
  row via CSS, `withPlannedChoice` folds the no-JS post into `plannedMin` in `/api/timer`;
  the server still validates), and a full-width "Start focus" that sticks to the bottom on
  phones. Picks survive background refreshes (writable deriveds on primitives only).
- **Daily-goal ring** lives at **Home** in the nav, once (`AppNav` + `GoalRing.svelte`): a
  ≈16 px ring before the word "Home" (desktop/tablet) and around the Home tab's icon (phones);
  accent while it fills, `--success` with a check once reached, none without a goal. Home's
  accessible name carries the progress (`t.nav.withProgress` + `t.goal.progress` /
  `progressDone`, after the overdue count). The avatar has no ring.
- **Logged today** (Home's stat, the goal ring at Home) comes from the root layout data
  `todayLog` (`server/stats.ts` → `todayLog()`: completed sessions only, one indexed query);
  add the active session on the client with `liveLoggedMin` + `runningSpan` (timer snapshot)
  — never count it on the server too. The root layout `load`
  must not read tracked `url` properties (it would re-run on every navigation); it refreshes
  through `refreshAll` (form actions, timer session changes, Log time / calendar edits).
- **Streaks**: rules live in `#lib/streak.ts` (threshold = daily goal or 25 min fallback, rest
  days = `settings.streak_rest_days` weekday bitmask, past days judged with the current goal);
  a day's minutes use the same attribution as `todayLog`/stats (`loggedMinutesByDay`) — never a
  second rule. The server sends only the streak through yesterday (root layout data `streak`,
  `server/streak.ts`; cached under an aggregate fingerprint of the past sessions — every
  `refreshAll` re-runs the root layout, and re-bucketing the history blocked the event loop
  ≈ 20 ms); pages show `pageStreak(data.streak, data.todayLog, runningSpan(…),
timer.serverNow)` so today moves live with the timer.
- Week navigation (`?week=`) is the shared `WeekNav.svelte`: Review uses ‹ range › + "This
  week" (extra controls in its children snippet); Plan and Calendar use `variant="toolbar"`
  (range, round ‹ ›, a "Today" capsule — wider than 720px only). Week links drop `?day=` and
  the page's `weekScoped` params (Plan's `other`).
- **Plan** (AB3, `routes/(app)/plan`): one header line — the large title "Plan", then the week
  toolbar and the filter (`QuestFilter round`; the quest checklist and the "Hide done tasks"
  switch, `?hideDone=1`) — on phones only the title, the filter and a Backlog button (sheet).
  The board (wider than 720px) is the Backlog rail and one column per day, each an inset
  grouped list of `PlanRow`s (round check in the quest colour, title over the duration; ▶ ⋯ on
  hover, always on touch; ⋯ holds Log time, ↑/↓, previous/next day, any day of the week,
  Backlog, Delete — the tap equivalent of drag & drop) with the day's **one** add row last
  (`TaskAddForm row`, action `add`: a quest or Other); Other tasks fold under "Other" (`?other=`).
  Drag & drop between columns and the rail stays. Columns share the board's width
  (`--plan-col-w` preferred, `--plan-col-min`‥`--plan-col-max`); in the **current week** past
  days fold into narrow strips (weekday, date, open count, overdue dot — still drop targets;
  a tap unfolds one, client-only), so today … Sunday fit without scrolling sideways; other
  weeks show all seven. Too narrow anyway, the board opens scrolled to show today … Sunday. Phones show the selected day as Home's list
  ("Thursday · 1 open", rows with "● quest" and the duration, the add row last).
- **Calendar** (AB3): logged sessions are `.event` blocks (soft quest-colour fill, colour
  edge; the running one with an accent outline), planned blocks `.event.planned` (dashed)
  behind the "Show plan" `Switch` (`?plan=1`, kept on week links); today's date sits in a
  filled accent circle; the now line is red `--now-line` with a dot.
- **Review on phones** (≤ 720px): a `SegmentedControl` **Week | Quarter** under the title, the
  choice in `?view=quarter` (server-read, `parseReviewView` / `reviewViewHref` in
  `#lib/review.ts`; switching is a history entry). Each view: one `SummaryCard` (three
  figures), compact bars (`DayBars` / `QuarterBars`), a grouped `QuestList` with Other as a
  row; the week nav only in the week view. Wider screens keep the grid and ignore `?view=`.
  One tree for both — CSS hides `desk-only` / `phone-only` parts, so phone-only elements get
  their own test ids (`sum-*`, `q-sum-*`, `list-row` inside `week-list` / `quarter-list`).
- **Phone day view** (Plan, Calendar ≤ 720px): `DayStrip.svelte` (the month + "Today" over
  Mon–Sun, sliding pill, one dot per day; swiping the strip steps a week — `onweek`, the same
  weekday, a history entry; no ‹ › on phones) + `DaySwipe.svelte` (swipe ±1 day, slide-in)
  show one day of the week; both use the pointer plumbing in `#lib/swipe-gesture.ts`. The day
  is `?day=` — client-only (the server never reads it, so a day change re-runs no `load`);
  resolve/step/link it with `#lib/day-view.ts`, swipe rules in `#lib/swipe.ts`. The pages
  still render the whole week; CSS hides the other days on phones (`PlanColumn selected`,
  `WeekGrid selected`), so desktop/iPad are unchanged and SSR needs no viewport guess.
- `Menu` popovers are `position: fixed` (placed from the trigger rect) so they escape
  scrolling/clipping containers such as the plan board. Placement is the pure `placeMenu`
  (`#lib/menu-place.ts`): below the trigger, else above, else shifted over it, else capped and
  scrolling — always inside the visual viewport minus the `--safe-*` insets (iOS keyboard,
  status bar, home indicator). Inside an open `<dialog>` they move
  into it and open as a `popover` (top layer) — menus/`QuestPicker` work in sheets.
  Safari never focuses a tapped button (the focused field blurs to nothing, after the finger
  lifts): code that reacts to focus leaving (e.g. `TaskAddForm row` folding) must also look at
  where the pointer went down; e2e emulates this with `safariTapFocus` (`e2e/support/touch.ts`).
- **Routes/layouts**: pages with the top nav live in the route group `src/routes/(app)/`
  (its `+layout.svelte` renders `AppNav` + `<main>`). `/focus` sits outside the group
  (full-screen, no nav). The root layout only loads global CSS, the timer snapshot and the
  app-wide dialogs.
- **First-run flow** `/welcome` (outside `(app)`, like `/focus`): welcome → daily goal → first
  quest + today's first step → first focus. The step lives in the URL (`?step=1…3`,
  `&task=<id>` after step 2; rules in `#lib/onboarding.ts`), writes are form actions reusing
  `parseDailyGoal`, `validateQuestForm`, `validateTaskTitle` and `startTimer` /
  `useTimer().start`. It runs only while `settings.onboarded_at` is null (`isOnboarded` /
  `markOnboarded`, `server/settings.ts`); only a **first-device** `/setup` redirects there
  (`postSetupTarget`) — never `/pair`, `/pair/session` or app pages, so leaving halfway traps
  no one. Finishing or "Skip setup" sets `onboarded_at`; then `/welcome` redirects to `/`. The
  seed marks the install onboarded (the e2e suite relies on it).
- **Timer**: never compute timer state on the client. Mutations go through
  `POST /api/timer` (`server/timer.ts`); clients render from the snapshot via the pure
  `timerView()` (`#lib/timer.ts`). In components use `useTimer()` (`#lib/timer-store.svelte.ts`,
  context store created in the root layout — not a module singleton, SSR-safe):
  `timer.view`, `timer.command('pause')`, `timer.start({...})`, `timer.logTarget = task`
  (opens "Log time…"). Code that deletes tasks/sessions behind the timer's back must call
  `broadcastTimer()`.
- **Web Push** (timer phase ends + app badge): pure rules in `#lib/push.ts` (endpoint
  allowlist = SSRF guard, body validation, `nextPushEvent` / `lastPhaseEnd`, texts,
  `notificationsState`), keys/subscriptions/sending in `server/push.ts`, WebCrypto VAPID +
  `aes128gcm` in `server/push-crypto.ts` (no dependency), the scheduler in
  `server/push-scheduler.ts` (started by `init` in `hooks.server.ts`). The scheduler re-arms
  from every `publishTimer` snapshot and sends pomodoro phase ends that `materialize` publishes
  (`publishPhaseEnd`, after commit) — so every timer change must end in `broadcastTimer()` /
  `publishTimer`, never a silent DB write. One push per event key (`claimEvent`, DB
  compare-and-set). New push services go into `PUSH_HOSTS` / `PUSH_HOST_SUFFIXES` (+ tests),
  never "any https URL". `revokeDevice()` deletes the device's subscriptions. The app icon
  badge (today's open + overdue tasks, root layout `badge`; `taskCounts` / `badgeCount()`) is set by `syncAppBadge`
  (`#lib/push-client.ts`) only while this device has notifications on; badge/notification
  APIs are feature-detected and never throw or log.
- **Overdue tasks**: `day < today` (server `TZ`), not done, kind `other` or an open quest —
  computed, never stored; pure rules in `#lib/overdue.ts` (`isOverdue`, `compareOverdue`,
  ages, `appendOrders`), SQL twin `overdueCondition` + `listOverdue` / `taskCounts` /
  `rescheduleOverdue` in `server/tasks.ts`. The planned day only changes through explicit
  actions (shared `overdueTo` action, `POST /api/overdue` for the palette, `toBacklog`,
  `toggle`, `deleteTask`) — never auto-rollover. Rows: `components/tasks/OverdueList.svelte`
  (Home's `OverdueGroup` with `grouped`, Plan's rail group); nav dot from root layout `overdueCount`; colour
  only via `--overdue` (dots/markers). The root layout refreshes all data once the server's
  day ends (`dayEndsAt`, `nextDayStart`).
- **Repeating tasks** (#45): a series in `task_series` (rule, start/end day, skipped days),
  each occurrence an ordinary task (`series_id` + `occurrence_day`). Rules in
  `#lib/recurrence.ts` (RRULE subset, presets), data access in `server/recurrence.ts`. A load
  that lists the tasks of a day must `await ensureOccurrences(from, to)` first (never before
  today, idempotent). Deleting an occurrence goes through `deleteTask` (records the skip);
  "Stop repeating" is the shared `stopRepeat` action. A missed occurrence stops being overdue
  once a later one is due (`superseded` / `notSuperseded`).
- **Labs** (#48, `?section=labs`, `components/settings/LabsSection.svelte`): experimental
  features, off until switched on — `settings.labs` holds the enabled keys of `LAB_FEATURES`
  (`#lib/labs.ts`; unknown keys are dropped when read, so retiring a lab needs no migration).
  One `Switch` per lab (the `labs` action, autosave); a lab that is off hides its UI and stops
  its background work. A new experiment goes here first.
- **Accountability webhooks** (the first lab, `docs/WEBHOOKS.md`): reviews as signed JSON to up
  to five URLs (e.g. a T3 Code "On webhook" task). Rules, payload (`libe.review.v1`,
  `buildReviewPayload`), `dueReviews`, retries in `#lib/webhooks.ts`; data, review building and
  sending in `server/webhooks.ts`; a minute pass in `server/webhook-scheduler.ts` (started by
  `init`, `kickWebhooks()` after Settings changes). A delivery's body is built once and every
  attempt is claimed by a compare-and-set, so retries resend the same bytes and nothing goes
  out twice at once. Outbound URLs are requested only through `safeFetch` (`server/outbound.ts`,
  shared with the calendar feeds): it resolves once, checks every address and connects only
  to a checked one (no second DNS lookup — DNS rebinding) — https and public addresses only
  unless `LIBE_WEBHOOK_ALLOW_PRIVATE`; never a plain `fetch` of a stored URL
  (`checkPublicHost` is only the early check when a URL is saved). UI:
  `components/settings/WebhookList.svelte` (rows, sheet with secret, T3 Code values, "Send
  test", deliveries).
- **Subscribed calendars** (#46): ICS feeds in `calendar_feeds`, added/edited in Settings →
  Calendars (`components/settings/CalendarFeedList.svelte`, actions `addCalendar`,
  `updateCalendar`, `refreshCalendar`, `deleteCalendar`), shown read-only in the Calendar
  (`.event.feed` blocks sharing the lanes with sessions, all-day chips in the day header,
  `FeedEventDialog` with "Log this time"; `feedWeek` in `#lib/calendar.ts`). Parsing and
  recurrence in `#lib/ics.ts` (no dependency), rules and the SSRF address check in
  `#lib/calendar-feeds.ts`, fetching/caching in `server/calendar-feeds.ts`. Every feed request
  goes through `fetchFeed` → `safeFetch` (public addresses only, connecting to the checked
  address, unless `LIBE_CALENDAR_ALLOW_PRIVATE`; manual redirects, each hop re-checked;
  timeout, size cap) — never a plain `fetch` of a stored URL.
- **Durations as text** (planned or logged: task cards, backlogs, Next up, Calendar totals,
  Review day bars, session lists, goal texts) only via `formatDurationMin` / `formatDurationMs`
  (`#lib/duration.ts`: `25 min`, `1 h 30 min`; i18n `goal.duration` uses it). Clock style
  (`formatClock`) is only for the running timer, decimal hours (`formatHours`) for stats/KPIs.
  Where a card shows a duration, say whether it is planned or logged.
- **Logged time by day**: stats (`stats-core.ts`), the Review (`#lib/review.ts`) and streaks
  (`loggedMinutesByDay`) attribute a whole session to the day of `started_at`; the Calendar (`#lib/calendar.ts`) draws/totals actual spans, split at midnight.
  Calendar edits/logs go through `/api/sessions` (`POST`, `PATCH /[id]`, `DELETE /[id]`), validated
  by `validateSessionSpan` / `validateManualLog` in `#lib/manual-log.ts` — reuse them, don't
  re-implement the rules.
- Pages hold an open SSE connection, so `networkidle` never fires in browser tests — wait for
  `html[data-timer=live]` (set by the root layout once the stream is connected) instead
  (`gotoLive` / `live` in `e2e/support/fixtures.ts`).
- **Logging and errors**: server code never calls `console.*` — use `log.error/warn/info/debug`
  from `#lib/server/log.ts` (one JSON line per entry, stderr for error/warn; `LIBE_LOG_LEVEL`,
  default `info`; fields named like secrets are redacted by the pure `#lib/log-core.ts`). Log
  an `err` field, never request bodies, cookies, tokens or query strings. `handleError`
  (`hooks.server.ts`) logs every unexpected error / `error(5xx)` once (method, pathname, route,
  status) and returns `errorId` (`App.Error`), which `routes/+error.svelte` shows; 4xx are not
  logged. Background jobs report each pass through `server/job-health.ts` (`jobOk` / `jobFailed`
  → first failure and recovery are logged, repeats not); `/api/health` adds
  `jobs: { push, webhooks, calendars }` = `ok | stale | off` (200 while the DB is up, 503 only
  when it is down; never any messages). A new background job registers there and must catch
  everything so its loop survives.
- **Auth** (M7): `hooks.server.ts` sets `event.locals.device` (cookie `libe_device` or
  `Authorization: Bearer`). Routes outside `isPublicPath()` (`#lib/auth.ts`) can rely on
  `locals.device!`; a new public route must be added there (and to its test). Pure rules live
  in `#lib/auth.ts`, crypto in `server/tokens.ts`, data access in `server/devices.ts`.
  Code that revokes devices goes through `revokeDevice()` (closes their SSE streams).
- **Browser tests/scripts must pair first**: `POST /setup` (form fields `secret`, `name`) with
  `Origin` = the app origin returns the `libe_device` cookie; put it into the browser context
  (`storageState`) or send it as `Authorization: Bearer <token>` to the API. `POST /api/devices/codes`
  (Bearer) issues pairing codes for multi-device tests. The rate limit is 10 failed attempts
  per IP and minute (in memory — restart the server to reset); the e2e server runs with
  `ADDRESS_HEADER=x-forwarded-for`, so tests send a fresh `X-Forwarded-For` (`freshIp()`).
- **Desktop app from the server's pages**: only `#lib/desktop.ts` talks to Tauri
  (`desktopApp()` → `null` outside the app). Remote pages may call nothing but the four
  `update_*` commands, `app_unpair` and `app_quit` (runtime capability, `SERVER_COMMANDS` in
  `src-tauri/src/lib.rs`); a new command must be listed in `src-tauri/build.rs` and granted
  explicitly. Settings → Desktop app (`components/settings/DesktopAppSection.svelte`,
  `?section=desktop`) is the update UI and has "Change server / Unpair…". Only macOS has a native menu; on Linux/Windows
  `src-tauri/src/shortcuts.js` (injected into every page) handles Ctrl+R / Ctrl+Q.
  Nix builds compile with `LIBE_DISTRIBUTION=nix` (`updates::Distribution`): no self-updates,
  `update_state` reports `managedBy: "nix"` and Settings explains the flake input instead.
  The Nix package's source is a `lib.fileset` of `src-tauri/` files (`nix/source.nix`): a new file the client
  build reads must be added there.
  **Start speed** (docs/TAURI.md → "Speed"): a paired start navigates straight to
  `{server}/` (the cookie lives in the webview's persistent store) while Rust checks the token
  alongside only to show "Can't reach your server" quickly (`watch_start`, 5 s connect
  timeout); the `/pair/session` bootstrap runs only after pairing or when the server redirects
  to `/pair` (lost cookie). The local page shows the app's top bar as a skeleton meanwhile. The
  desktop app registers **no service worker** (and removes an earlier one: the webview's HTTP
  cache keeps the immutable build files). On Linux `src-tauri/src/rendering.rs` turns
  WebKit's DMA-BUF renderer off for NVIDIA's driver / no GPU render node (user's
  `WEBKIT_DISABLE_DMABUF_RENDERER` wins). Pages preload the Latin Geist font
  (`#lib/preload.ts`): WebKit holds the first paint until it is there.
- **PWA**: the service worker (`src/service-worker/`, production only, never inside the
  desktop app) must never cache
  `/api/**`, page data or authenticated HTML — only build assets, `static/` files and
  `/offline`. Its `push` handler always shows a notification (iOS drops subscriptions after
  silent pushes) and opens only in-app paths on click. Full-screen/fixed UI must pad with the `--safe-top/right/bottom/left` tokens.
  On touch screens inputs are ≥ 16 px and buttons get ≥ 44 px hit areas automatically
  (`global.css`); give icon-only links `class="hit-target"`; anything that needs hover or
  drag & drop needs a tap/menu equivalent. `Menu` popovers are portalled into `<body>`.
- **UI language (i18n)**: English (default) and German, no library. Every user-visible string
  lives in `src/lib/i18n/en.ts` (source of truth, type `Messages`) **and** `de.ts` (typed
  `Messages` — a missing key fails `bun run check`); add new strings to both (German: informal
  „du“, real Umlauts, glossary in `docs/ROADMAP.md`). Components: `const t = useI18n()`
  (`#lib/i18n/context.svelte.ts`) → `t.nav.home`, `t.intl`. Server: `i18n(locals.locale)`
  (`locals.locale` from `hooks.server.ts`: `settings.language`, `auto` → `Accept-Language`).
  Pure modules return error codes (`ErrorCode`) that the action/endpoint translates
  (`t.errors[code]`, `translateErrors`) — never English text. Display dates/numbers via
  `Intl` with `t.intl` (`formatDayLabel(day, opts, t.intl)`, `formatHours(h, t.intl)`); fixed
  `en-US`/`en-CA` formatters are only for machine parsing. Desktop-app texts: `src-tauri/ui/main.js`
  translates Rust `Problem` codes. e2e runs with `locale: 'en-US'` and asserts English; only
  `i18n.spec.ts` switches language (and resets it to `auto`). Code and comments in English.

## Styling rules

- The look is **"Apple + Linear"** (`docs/ROADMAP.md` → "R4 — what exists"): a black ground,
  elevation through lightness (each raised layer a step lighter, not shadows), few and soft
  borders ("structure is felt, not seen"), a nav that recedes, near-white text, one restrained
  blue accent, the **Geist** font, and Apple's system colours for quests. **The accent is only
  for the primary action and the "now"**: the one filled button, the running timer, "today"
  markers (the Calendar's date circle), focus rings — and, as Apple's tint, interactive text
  (links, active tab/filter, selection ticks, drop lines). The one exception is **the now line**
  of every time grid (Calendar, Home's day plan): red `--now-line` like Apple Calendar (AB3,
  the owner's choice). Never decoration: numbers are `--text`, charts and
  non-"now" progress use quest colours or `--progress-fill`, deltas are muted (no green/red),
  the streak flame is `--streak` (Apple orange, the one reward colour). `--accent` is for
  fills, lines, rings and dots; wherever the accent is a **text or icon colour** use
  `--accent-text` (the accent itself is too dark for text on black). Visual changes are first
  rendered as variants on the real pages and picked by the owner, then applied.
- Only token variables for colours, spacing, radii, font sizes (`var(--surface)`, `var(--space-4)`…).
  Add a token to `tokens.css` instead of hard-coding a value that repeats. **No colour literals
  outside `tokens.css`** (hex/rgb/hsl), and states use role tokens rather than the accent mixed
  by hand: `--accent-text` (accent as text/icon colour), `--control-on` (checked controls),
  `--selected-bg` / `--selected-border` / `--selected-text` (selections), `--focus-ring` (via
  `--ring`), `--backdrop`, `--shadow-color`
  — so a new look or a light theme only changes `tokens.css`. After changing colours run
  `bun scripts/contrast.ts` (also: `bun scripts/contrast.ts draft.css` for a palette draft);
  `scripts/contrast.test.ts` enforces it in `bun run test` (its `KNOWN_GAPS` only shrinks).
- Global utilities (`src/lib/styles/global.css`): `.label` (section label in sentence case:
  `--fs-label`, semibold, muted — no uppercase; only the Focus screen keeps uppercase), `.card`,
  `.muted`, `.tabular`, `.event` (a block on a time grid like an Apple Calendar event: a soft
  fill in `--q` with a colour edge; `.event.planned` only outlined, dashed — Calendar, Home's
  day plan; `.event.feed` a softer fill for a subscribed calendar's event), `.sr-only`, `.strike` (animatable strike-through, full under `.struck`).
- Charts are plain divs/SVG (no chart library); sizes come from the `--chart-*` tokens and every
  chart needs a text alternative (aria-label or `.sr-only` text).
- Shared primitives: `Button` (primary/secondary/ghost, sm/md, icon), `QuestPill`, `PageHeader`,
  `Avatar`, `ColorSwatches`, `EmojiPicker`, `Dialog` (centred modal; bottom sheet on phones),
  `EmptyState` (symbol, title, one line, one primary action),
  `MiniPlayer` (phone timer bar, rendered by the `(app)` layout), `DayStrip` / `DaySwipe`
  (phone day view). Apple-style (later milestones move more pages to these): `GroupedList`
  (inset grouped rows, header/footer; with `options` a radio choice list with a checkmark) +
  `GroupedRow` (label left, control right, or a borderless text field filling the row),
  `GroupedNavRow` (tile, label, value, chevron; `href` for a no-JS link, `tile` colours the
  tile), `Switch` (iOS switch) and `SegmentedControl` (radio group); `GroupedList` with
  `multiple` is a checklist (checkboxes, every checked row ticked), an option's `detail` is a
  muted value before the tick, `optionRow` (a snippet) renders a row's content in place of the
  label (a title over a detail line; the tick stays) — tokens `--grouped-*`, `--segmented-*` (inside a dialog
  set `--grouped-bg: var(--grouped-bg-raised)` and the raised separator, like `QuestForm`; dialogs and sheets paint `--dialog-bg` — the grouped grey in light, so their lists are white rows like iOS).
  Look at `/styleguide` in the running app before building new UI.
- **Titles and figures**: every page title is the global `h1` — the large bold title
  (`--fs-title-lg`, phones `--fs-title`, `--fw-bold`, `--tracking-title`); don't restyle it per
  page. Big numbers (KPIs, totals, the Focus clock) use `--fw-figure` and `.tabular`.
- Dark **and** light theme (R3, iOS grey): dark is the default; every light value lives only in
  `tokens.css` — one `[data-theme='light']` block and an identical `[data-theme='auto']` block under
  `prefers-color-scheme: light` (contrast.test enforces they stay equal). A new colour therefore
  always needs a light value in **both** blocks; run `bun scripts/contrast.ts` (it checks both
  themes). The theme is a **per-device** choice (`libe_theme` cookie, `#lib/theme.ts`: `parseTheme`
  in `hooks.server.ts` renders `data-theme` on `<html>` + the `theme-color`/`color-scheme` metas;
  after a Settings save the client switches at once with `applyTheme`). Missing/invalid cookie =
  dark. App icons, the PWA manifest and the Tauri shell stay dark.
  Keep focus rings (`:focus-visible` uses `--ring`). Make layouts work down to ~375px.
  Below 720px the nav is a floating capsule at the bottom (icons with a small label under each —
  `t.nav` names, "Me" under the account avatar, the active tab in `--accent-text` on a sliding
  pill — no Focus tab; `TAB_ITEMS` / `activeTab` in `#lib/nav.ts`); the top
  bar keeps brand + search. `main` pads for capsule and mini-player (`--tabbar-*`, `--player-h`).
  The capsule is `position: fixed` and must never have a sticky, transformed or filtered
  ancestor (WebKit carries a fixed element along with a sticky one — the capsule drifted while
  the page bounced): on phones the top bar holding it is therefore fixed too (`.nav-space`
  keeps its place), not sticky. `mobile.spec.ts` checks the ancestors and the bottom edge.
  iOS 26's home-screen app sizes the viewport one top inset short while the page is shorter
  than the screen (WebKit bug 301108; the capsule then sat ~59pt higher on empty pages):
  `global.css` gives `html` in `display-mode: standalone` a
  `min-height: min(100lvh, 100% + --safe-top)` — keep it; Chromium can't reproduce this.
- **Mobile UX principles** (phones ≤ 720px, the iPhone home-screen PWA):
  - _Hierarchy_: at most **one** filled accent button per screen and per dialog, on every
    width (Settings has none; Quests creates only from its header); everything else
    secondary/ghost. The running Focus screen has two round stopwatch buttons — Complete grey,
    Pause/Resume (or Start) filled. Home's "Next up" card (above the lists, desktop too) is the
    primary "what now?" while no timer runs; with a timer, the mini-player is the "now" (the
    top-bar timer chip is hidden on phones).
  - _Thumb zone_: primary actions low on the screen — dialogs are bottom sheets whose
    `.dialog-actions` row sticks to the bottom with a full-width primary button. Give every
    dialog's button row `class="… dialog-actions"`; wrappers that unmount on close use
    `Dialog`'s `onclosed` (fires after the exit animation), not an effect on `open`.
  - _Micro-interactions_: short and subtle, only via the motion tokens (`--dur-*`, `--ease-*`,
    `--press-*` in `tokens.css`; JS through `#lib/motion.ts`: `motionMs`, `rise`, `tickIn`,
    `fadeScale`, `pop`, `rowIn` (rows that appear), `listFlip` (rows that move); sheets use
    `--ease-sheet`). Never animate the first paint (Svelte's local intros already skip it).
    Touch press feedback is global (`scale`/`filter`, so components keep their `transform`s).
    Everything stops under `prefers-reduced-motion` (global rule + `motionMs` → 0).
    Animate on the tap; task changes also _show_ on the tap through the optimistic overlay
    (above), never through local copies of the data — the server's answer reconciles them.
  - _Never overload data_: on phones show less, details on demand; don't add numbers/charts —
    fold or drop them (Home's week total is hidden on phones; the streak hint is a tooltip).
- The mark's geometry and colour roles live once in `#lib/logo.ts` (used by `Logo.svelte`).
  Every static icon (`static/favicon.svg`/`.ico`/PNGs, `static/icons/`, `assets/icon.svg`,
  `src-tauri/icons/`) is generated from it and `tokens.css` by `bun scripts/icons.ts`
  (Playwright Chromium + `tauri icon`) — never edit them by hand; rerun it after changing the
  logo or `--accent` / `--text` / `--bg` (`scripts/icons.test.ts` fails on a stale `favicon.svg`).

## End-to-end tests

Playwright (`@playwright/test`, pinned) in `e2e/`: config `e2e/playwright.config.ts`, specs per
feature in `e2e/specs/` (quests, home, plan, focus, calendar, review, auth, pwa, pages, mobile,
i18n, palette, profile, streak, mobile-polish, day-view, push, overdue, onboarding, settings,
recurring, calendar-feeds, webhooks, menus, optimistic, navigation),
helpers in `e2e/support/` (`settings.ts`: `openSettings` — the sheet on phones, the pane
on wider screens — `choose`, `closeSheet`; `touch.ts`: real touch drags over CDP, `settle`, `safariTapFocus`), the Tauri spec in `e2e/tauri/`. Artefacts (traces/screenshots only on
failure, HTML report, auth state) go to the ignored `e2e/.output/`.

- **Isolation**: the suite never touches the dev DB `libe`. Playwright's `webServer` runs
  `e2e/support/serve.ts`, which drops/creates **`libe_e2e`** on the dev Postgres (:54330,
  `bun run db:dev` must be up), migrates, seeds, then serves the **production build**
  (`build/index.js`) on **:3124** with its own `LIBE_SETUP_SECRET`, `ORIGIN`, `TZ=Europe/Berlin`
  and `ADDRESS_HEADER=x-forwarded-for`. Global setup pairs one device via `/setup` and stores
  it as the default `storageState` (token in `e2e/.output/state/`). The Tauri spec uses
  `libe_e2e_tauri` on :3125; the PWA offline test starts a second server on :3126.
  `reset` refuses any database not named `libe_e2e*`. `push.spec.ts` runs a fake push
  service on :3129 (`e2e/support/fake-push.ts`, allowed via `LIBE_PUSH_TEST_ENDPOINT_ORIGIN`
  in `serverEnv`) and decrypts what it receives (`e2e/support/web-push.ts`).
  `calendar-feeds.spec.ts` serves ICS feeds from a fake calendar host on :3130
  (`e2e/support/fake-ics.ts`; `serverEnv` sets `LIBE_CALENDAR_ALLOW_PRIVATE`).
  `webhooks.spec.ts` records reviews on a fake receiver on :3131
  (`e2e/support/fake-webhook.ts`; `serverEnv` sets `LIBE_WEBHOOK_ALLOW_PRIVATE`).
- **Projects**: `desktop` (1600×1000 Chromium, everything except `@mobile-only`),
  `mobile-iphone` / `mobile-ipad` (`isMobile`, `hasTouch`, iOS UA; only tests whose title
  contains `@mobile` or `@mobile-only`). `workers: 1` — one DB, one active timer.
- **Running**: `bun run test:e2e` builds first (`vite build`), then runs; to iterate without
  rebuilding: `bunx playwright test -c e2e/playwright.config.ts --project=desktop plan` (add
  `-g "<title>"`, `--repeat-each=2`, `--headed`, `--debug`). `bun run test:tauri` also builds
  `src-tauri` (debug) and needs Xvfb, WebKitWebDriver and `~/.cargo/bin/tauri-driver`.
- **Fixtures** (`e2e/support/fixtures.ts`): `sql` (postgres.js on `libe_e2e`), `api`
  (Bearer-authenticated request context), `token`, and an automatic `console` guard that fails
  a test on any browser console error/uncaught exception — expected ones are allowed
  explicitly (`console.allow(/status of 400/)`); extra contexts are watched with
  `console.watch(ctx)`. Helpers: `gotoLive`, `reloadLive` (waits until no page data is in
  flight), `actionDone(page, 'name')` (form action answered **and** page data reloaded —
  create it before the click), `timerCmd` / `discardTimer`, `expectNoHorizontalScroll`.
  `e2e/support/db.ts`: `createQuest/createTask/createSession` (wall times converted by
  Postgres in `Europe/Berlin`), `today`, `emptyPastWeek`, `loggedMinutes`, `uid()`.

**Adding a test** — rules (the suite is meant to stay small and trustworthy):

1. Assert behaviour a plausible code change could break: state **after a reload**, the DB
   row (`sql`), propagation to another page/tab, validation boundaries, ordering, permissions.
   Never assert static markup, constants, or values the test typed without a server round-trip;
   "the page loads" belongs only in `pages.spec.ts` (one test per page).
2. Create your own data with unique names (`uid()`), or read seed data without changing it.
   Never depend on test order or on another test's leftovers (`--repeat-each=2` must pass).
   Global state (the timer, pomodoro settings, language, profile, daily goal, rest days, labs) is reset in `beforeEach`/`afterEach`.
3. No fixed sleeps: Playwright's auto-waiting `expect`, `expect.poll` (DB), `actionDone`.
   Shift time in the DB (`started_at - interval '…'`) instead of waiting for it.
4. Don't re-test pure logic the unit tests cover (`src/**/*.test.ts`) — test its integration.
   No pixel/screenshot comparisons.
5. When a test guards a bug, check that it fails with the bug reintroduced (temporarily —
   never commit the mutation), and that it passes again afterwards.

## Pull request screenshots and videos

UI changes need before and after screenshots (desktop and phone width if the layout changed),
plus a short video when the change is about motion or timing. They never go into this repo, not
even on a side branch. The GitHub API has no attachment upload, so agents put them into the
public repo [`antonsxh/libe-pr-media`](https://github.com/antonsxh/libe-pr-media), one folder
per PR, after the PR exists (`$SCRATCH` = any temp directory outside this checkout):

```sh
git clone -q --depth 1 https://github.com/antonsxh/libe-pr-media.git "$SCRATCH/pr-media"
mkdir -p "$SCRATCH/pr-media/<pr>" && cp before.png after.png "$SCRATCH/pr-media/<pr>/"
git -C "$SCRATCH/pr-media" add -A && git -C "$SCRATCH/pr-media" commit -qm "PR #<pr>: <topic>"
git -C "$SCRATCH/pr-media" push -q    # then embed in the PR body:
# ![before](https://raw.githubusercontent.com/antonsxh/libe-pr-media/main/<pr>/before.png)
```

Check that each URL returns 200 before editing the PR body. Videos (`.mp4`/`.webm`) are only
linked — GitHub plays inline only videos dragged into the PR in the browser. Everything in that
repo is public: no tokens, pairing codes, setup secrets or real personal data in a screenshot.
Never rewrite or delete existing files there (merged PRs still show them). Human contributors
just drag the files into the PR description ([`CONTRIBUTING.md`](CONTRIBUTING.md)).

## CI and releases

GitHub Actions (`.github/workflows/`), runbook in [`docs/RELEASING.md`](docs/RELEASING.md).
`ci.yml` runs `checks.yml` (check/lint/unit/build, e2e desktop + iPhone/iPad against a Postgres
service on :54330, Tauri clippy + e2e) and `docker.yml` (amd64 + arm64 image build + smoke test)
on every PR and push to `main`. `release.yml` publishes **nightly** (gate checked after every green CI
run on `main` and on a twice-hourly best-effort schedule: `main` moved and the last nightly is ≥ 6 h old), **preview** (manual, any branch, draft) and **stable** (manual
promotion of the latest nightly, or a `vX.Y.Z` tag): GitHub release with desktop installers +
`ghcr.io/antonsxh/libe` tags (`nightly` / `stable`, `latest`, versions).

- On pull requests `ci.yml` runs only the slow jobs (e2e, Tauri, Nix, Docker) the changed
  files can affect (job `changes`, rules in `scripts/ci-scope.ts`); `verify` always runs, and
  pushes to `main`, dispatches and releases run everything. A file no rule knows runs
  everything, and `ci-scope.test.ts` fails on any tracked file without a rule: when a job starts
  reading a new path, or you add a new kind of file, add its rule. The one check to require is
  `CI result` (green when every job passed or was skipped).
- Versions: `package.json` = last stable release; `scripts/release.ts set-version` keeps
  `src-tauri/tauri.conf.json`, `Cargo.toml` and `Cargo.lock` equal — never bump by hand.
  Release logic lives in `scripts/release.ts` (unit tests next to it; `bun run test` covers `scripts/`).
- `vite build` must work **without** `.env` (Docker, CI): env vars read at build time need a
  schema that allows `undefined`; enforce them at runtime instead (see `DATABASE_URL` in
  `src/env.ts` / `#lib/server/db/index.ts`). Bun auto-loads `.env` from the cwd, so test that
  from a clean checkout.
- Bun's version is pinned by `packageManager` in `package.json` (used by CI); keep the
  Dockerfile's `oven/bun` tag on the same minor. Actions are pinned by commit SHA.
- NixOS: `checks.yml` runs `nix flake check`; CI on `main` also pushes the package to Cachix
  (also after a stable release: `finalize` dispatches `ci.yml` for its version bump).
  Unreleased builds are versioned `+src.<source hash>`, not by commit, so commits that leave
  the client source alone substitute main's build instead of compiling it. After a nightly or plain
  stable release, `release.yml` builds the release's Nix commit (`release.ts nix-commit`:
  released commit + version files + `nix/release.json`, deterministic) on x86_64 and aarch64,
  pushes it to Cachix (secret `CACHIX_AUTH_TOKEN`) and only then moves `channel/<track>` and
  tags `nix-v<version>` (`nix-publish`, never backwards). Never commit to `channel/*`.
- **Dependabot** (`.github/dependabot.yml`, Mondays 06:00 Europe/Berlin, 7-day cooldown): actions
  (SHA pins and their `# vX.Y.Z` comments), `bun` (reads `bun.lock`), `cargo` (`src-tauri`) and
  `docker-compose` (postgres, caddy), each grouped into one minor+patch PR and one major PR a week
  (`CI:` / `Deps:` prefixes). Ignored on purpose: majors of svelte, `@sveltejs/*`, vite, `tauri*`
  crates and `@tauri-apps/*` (migrations, and the CLI must match the crate; Dependabot cannot group
  across ecosystems), postgres majors (need dump/restore), and the exact pins `@playwright/test`,
  `selenium-webdriver`, `jsqr` (CI's runner image/Chromium cache and the Tauri e2e depend on them).
  Not covered: Nix flake inputs (`nix flake update` by hand), `packageManager` and the Dockerfile's
  `oven/bun` tag (same minor, bumped together by hand — so no `docker` entry).
- Validate workflow edits with `actionlint` before pushing (config: `.github/actionlint.yaml`).
- CI time goes mostly to apt mirror downloads, not builds: the Tauri job caches its `.deb`s
  (`~/apt-archives`), the e2e job installs no system packages (the runner image has Chromium's
  libraries). Rust and Docker layer caches are saved from `main` only (10 GB repo quota);
  PRs and releases restore them. Desktop and iPhone/iPad e2e run in one job.
- Releases skip `checks.yml` when the commit already passed it (`ci.yml` push run, or the
  nightly a stable promotes); automatic nightlies (`isAutomaticNightly`) wait for CI and never ship a red commit
  (`checksDecision` in `scripts/release.ts`). Jobs after the optional `checks` need explicit
  `if: !cancelled() && …` conditions, or a skipped job skips the whole release.
- Desktop auto-update: release builds sign updater payloads with the secret
  `TAURI_SIGNING_PRIVATE_KEY` (public key in `tauri.conf.json`); the release job writes
  `latest.json` (`release.ts updater-manifest`) and copies it to the `update-feed` release as
  `stable.json` / `nightly.json`. Never change the public key without a migration plan —
  installed apps only accept updates signed with the key they shipped with.

## Database changes

1. Edit `src/lib/server/db/schema.ts`.
2. `bun run db:generate --name <short_name>` → commit the new file in `drizzle/` (and `drizzle/meta`).
3. Never edit or delete a migration that is already committed; add a new one.

## Definition of done (every milestone)

- `bun run check` → 0 errors, 0 warnings
- `bun run test` → green (add tests for non-trivial pure logic: date math, timers, ordering, aggregations)
- `bun run lint` → clean
- `bun run build` → succeeds
- `bun run test:e2e` → green (and `test:e2e:mobile` when touching layout/touch UI,
  `test:tauri` when touching `src-tauri/` or the pairing/session API); new behaviour gets an
  e2e test that follows the rules in "End-to-end tests"
- Manually exercised against a real DB (`bun run db:dev`): migrations apply on an empty DB, pages
  render (no SSR errors / console errors), mutations persist after reload.
- Update `docs/ROADMAP.md` (status + any decisions) and keep this file accurate.
- Commit with a clear message (`M<n>: …`). Do not commit `.env`.
