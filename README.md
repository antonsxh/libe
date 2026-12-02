<p align="center">
  <img src="assets/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">libe</h1>

<p align="center">
  <b>Every hour, tied to what matters.</b><br>
  A calm, self-hosted planner: a few long-running quests, today's tasks, a focus timer<br>
  and an honest look at where your week went.
</p>

<p align="center">
  <a href="#quick-start">Install</a> ·
  <a href="https://github.com/antonsxh/libe/releases">Desktop app</a> ·
  <a href="docs/SELF_HOSTING.md">Self-hosting guide</a> ·
  <a href="docs/ROADMAP.md">Roadmap</a>
</p>

<p align="center">
  Self-hosted · No accounts, your devices are the login · Web, iPhone/iPad, macOS, Windows, Linux · English &amp; Deutsch
</p>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/media/home-light.png">
  <img src="docs/media/home-dark.png" alt="libe's Home: the greeting and today's date, a Next up card with Start focus, today's tasks coloured by quest, and the daily plan with the current time">
</picture>

## How it works

1. **Pick a few quests.** Long-running goals — "Run a half marathon", "Launch my idea" — each
   with a colour, an emoji and an optional weekly time budget.
2. **Plan your days.** Give each quest small next steps and put them on the days of the week,
   or keep them in the backlog. Tasks without a quest go under _Other_.
3. **Focus.** Start a Pomodoro, a countdown or an open stopwatch on a task. Every minute is
   logged against its quest.
4. **Review.** See where the week and the quarter went, per quest and against your budgets.

<p align="center">
  <img src="docs/media/plan.png" width="49%" alt="The Plan page: a backlog grouped by quest and one column of tasks per day of the week">
  <img src="docs/media/review.png" width="49%" alt="The weekly review: quest hours against the target, hours per day and hours per quest against each budget">
</p>

## Features

- **Home** — the next step to take, today's tasks in one list, overdue tasks you can move to
  today, and a small timeline of the day.
- **Plan** — the week as columns with drag & drop, a backlog per quest and repeating tasks.
- **Focus timer** — Pomodoro, countdown or open-ended; synced live between all your devices.
- **Calendar** — the time you logged, your planned time blocks and your subscribed calendars
  (ICS) in one week view; log or correct time by hand.
- **Review** — week and quarter, per quest, compared with the time before.
- **Daily goal and streaks** — a ring that fills as you work, with rest days that don't break
  the streak.
- **Command palette** — <kbd>Ctrl</kbd>/<kbd>⌘</kbd> <kbd>K</kbd> to jump to any page, quest
  or task.
- **Notifications** — when a focus phase ends, plus a badge with today's open tasks.
- **Dark and light**, **English and German**, made for phones as much as for big screens.

<p align="center">
  <img src="docs/media/phone-home.png" width="32%" alt="Home on an iPhone, with the Next up card and the tab bar">
  <img src="docs/media/phone-review.png" width="32%" alt="The quarter review on an iPhone: three figures and quest hours per week">
</p>

## Quick start

You need Docker with Compose.

```sh
git clone https://github.com/antonsxh/libe.git && cd libe
cp .env.example .env    # set LIBE_SETUP_SECRET, e.g. openssl rand -base64 24
docker compose up -d
```

Open <http://localhost:3000>, enter the server password from `.env` and give this device a
name — you're in. Add more devices with a 6-digit pairing code from **Settings → Devices**.

For HTTPS (needed on iPhone/iPad and for notifications), updates, automatic backups (`compose.backup.yaml`) and running behind
your own reverse proxy, see the **[self-hosting guide](docs/SELF_HOSTING.md)**.

## Apps

|                             |                                                                                                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Browser**                 | Any modern browser, on any device that reaches your server.                                                                                          |
| **iPhone / iPad**           | Safari → Share → **Add to Home Screen**: full screen, notifications, an offline page. [Details](docs/SELF_HOSTING.md#iphone--ipad-home-screen-app)   |
| **macOS · Windows · Linux** | A small native app with automatic updates (stable or nightly): [releases](https://github.com/antonsxh/libe/releases), [docs/TAURI.md](docs/TAURI.md) |
| **NixOS**                   | `nix run github:antonsxh/libe/channel/stable`, or as a system package: [docs/NIXOS.md](docs/NIXOS.md)                                                |

Every app is a window onto your server — the server is the one place your data lives.

## Why libe?

- **For one person's goals**, not for managing a team. Few quests, small steps, real time.
- **Yours.** It runs on your server, with no accounts, no tracking and no cloud in between.
- **Calm.** One list for today, one primary button per screen, numbers only where they help.

## Built with

SvelteKit · Svelte 5 · Bun · Postgres with Drizzle · Tauri 2 · Nix

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) has the development
setup, [AGENTS.md](AGENTS.md) the conventions and [docs/ROADMAP.md](docs/ROADMAP.md) the plan.
