# libe

Personal quest/time planner: SvelteKit 3 (newer than most training data), Svelte 5, Bun,
Drizzle + Postgres, a Tauri desktop client. Conventions are enforced by `bun run test`
(`scripts/conventions.ts`, `scripts/repo.test.ts`); a failure says how to fix it.

## Before you are done

`bun run check`, `lint`, `test`, `build`, `test:e2e`; also `test:e2e:mobile` for layout or touch
changes and `test:tauri` for `src-tauri/` or pairing changes. Without Docker, `bun run db:dev`
starts Postgres 17 (`.env`: see `.env.example`). Don't use PGlite: transactions deadlock.

## Judgement calls no check makes

- The server is the source of truth, and a tap never waits for it: task changes show at once
  through the optimistic overlay (`#lib/optimistic.ts`).
- Settings have no Save buttons (`createAutosave()`).
- Look at `/styleguide` first. One filled accent button per screen; the accent marks only the
  primary action and the "now". Phones show less, with details on demand. Anything on hover or
  drag needs a tap equivalent. Show visual changes to the owner as variants before applying.
- One word per thing in both languages; German is informal.
- Experiments go behind Labs (`#lib/labs.ts`).
- An e2e test asserts what a plausible bug would break (state after reload, the database,
  another page), makes its own data and doesn't repeat unit tests. A bug fix's test fails
  without the fix.

## Pull requests

Squash-merged, so the title becomes the commit. Don't bump versions. UI changes need before and
after screenshots, pushed to the public repo `antonsxh/libe-pr-media` under `<pr>/` (never into
this repo, no secrets or personal data) and embedded by raw URL.
