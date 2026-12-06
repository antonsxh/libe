/**
 * English copy of the site — the source of truth: `de.ts` is typed `Messages`, so a missing or
 * extra key fails `bun run check`. Words follow the app (Quests, Tasks, Focus, Review).
 */
export const en = {
	locale: 'en',
	intl: 'en-US',
	language: { short: 'EN', switchLabel: 'Auf Deutsch lesen' },
	meta: {
		homeTitle: 'libe · Plan your week around what matters',
		homeDescription:
			'libe is a self-hosted planner and focus timer: a few long-running quests, small steps on your week, one task at a time — and an honest look at where your hours went.',
		downloadTitle: 'Download libe',
		downloadDescription:
			'Download libe for macOS, Windows and Linux, run the server with Docker, or add it to your phone’s Home Screen.'
	},
	nav: {
		skip: 'Skip to content',
		home: 'libe — home',
		main: 'Main',
		how: 'How it works',
		features: 'Features',
		selfHost: 'Self-hosting',
		github: 'GitHub',
		download: 'Download'
	},
	shots: {
		home: 'libe’s Home: today’s date, a Next up card with Start focus, today’s tasks coloured by quest, and the day’s plan with the current time',
		plan: 'The Plan page: a backlog grouped by quest and one column of tasks per day of the week',
		review:
			'The weekly review: quest hours against the target, hours per day and hours per quest against each budget',
		phoneHome: 'Home on an iPhone, with the Next up card and the tab bar',
		phoneReview: 'The quarter review on an iPhone: three figures and quest hours per week'
	},
	hero: {
		badge: (version: string) => `libe ${version} is out`,
		badgeFallback: 'Desktop apps for macOS, Windows and Linux',
		title: 'Plan your week around what matters.',
		lead: 'libe is a calm, self-hosted planner and focus timer. Pick a few long-running goals, put small steps on your week, work on one at a time — and see exactly where your hours went.',
		download: 'Download',
		selfHost: 'Self-host in 3 commands'
	},
	statement: {
		strong: 'A planner for one person’s goals, not a team’s backlog.',
		rest: 'Few quests, small steps, real time — and nothing that wants your attention for its own sake.'
	},
	how: {
		label: 'How it works',
		steps: [
			{
				title: 'Pick a few quests',
				text: 'Long-running goals — “Run a half marathon”, “Launch my idea” — each with a colour, an emoji and an optional weekly time budget.'
			},
			{
				title: 'Plan your days',
				text: 'Give each quest small next steps and put them on the days of the week, or keep them in the backlog.'
			},
			{
				title: 'Focus',
				text: 'Start a Pomodoro, a countdown or an open stopwatch on a task. Every minute is logged against its quest.'
			},
			{
				title: 'Review',
				text: 'See where the week and the quarter went, per quest and against your budgets.'
			}
		]
	},
	showcase: {
		plan: {
			label: 'Plan',
			title: 'Your week, as columns.',
			text: 'Drag tasks onto days, keep the rest in a backlog per quest, and let repeating tasks come back on their own.'
		},
		review: {
			label: 'Review',
			title: 'See where the time went.',
			text: 'Week and quarter, per quest, against your budgets and compared with the time before. Numbers only where they help.'
		}
	},
	features: {
		label: 'Features',
		title: 'Everything for a focused week.',
		items: [
			{
				icon: 'house',
				title: 'Home',
				text: 'The next step, today’s tasks in one list and a small timeline of the day.'
			},
			{
				icon: 'columns-3',
				title: 'Plan',
				text: 'The week as columns with drag & drop, a backlog per quest, repeating tasks.'
			},
			{
				icon: 'timer',
				title: 'Focus timer',
				text: 'Pomodoro, countdown or open-ended — synced live between your devices.'
			},
			{
				icon: 'calendar',
				title: 'Calendar',
				text: 'Logged time, planned blocks and your subscribed calendars in one week.'
			},
			{
				icon: 'chart-column',
				title: 'Review',
				text: 'Week and quarter, per quest, compared with the time before.'
			},
			{
				icon: 'flame',
				title: 'Daily goal and streaks',
				text: 'A ring that fills as you work, with rest days that keep the streak.'
			},
			{
				icon: 'command',
				title: 'Command palette',
				text: '⌘K or Ctrl K jumps to any page, quest or task.'
			},
			{
				icon: 'bell',
				title: 'Notifications',
				text: 'A nudge when a focus phase ends and a badge with today’s open tasks.'
			}
		]
	},
	phone: {
		label: 'Everywhere',
		title: 'Made for your phone as much as for your desk.',
		text: 'Phones show less and keep details one tap away. Add libe to your Home Screen and it opens like any other app — with notifications and an offline page.',
		points: ['iPhone, iPad and Android', 'macOS, Windows and Linux', 'English and German']
	},
	selfHost: {
		label: 'Self-hosting',
		title: 'Yours, on your own server.',
		text: 'libe is one small server with Postgres behind it. Every app is a window onto it, and your data lives in exactly one place: yours.',
		points: [
			{
				icon: 'user-round-x',
				title: 'No accounts',
				text: 'Your devices are the login — pair a new one with a 6-digit code.'
			},
			{
				icon: 'lock',
				title: 'No tracking, no cloud',
				text: 'Nothing leaves your server. There is no one in between.'
			},
			{
				icon: 'server',
				title: 'One container',
				text: 'An image for amd64 and arm64, Postgres 17 next to it.'
			}
		],
		code: [
			'git clone https://github.com/antonsxh/libe.git && cd libe',
			'cp .env.example .env    # set LIBE_SETUP_SECRET',
			'docker compose up -d'
		],
		guide: 'Read the self-hosting guide'
	},
	cta: {
		title: 'Start with an empty week.',
		text: 'Free, self-hosted and yours to keep.',
		download: 'Download libe',
		github: 'View on GitHub'
	},
	footer: {
		note: 'libe is a personal project.',
		links: {
			source: 'GitHub',
			releases: 'Releases',
			guide: 'Self-hosting',
			nixos: 'NixOS',
			desktop: 'Desktop app'
		}
	},
	copy: { copy: 'Copy', copied: 'Copied', label: 'Copy to clipboard' },
	dl: {
		title: 'Download libe',
		channel: {
			label: 'Release channel',
			stable: 'Stable',
			nightly: 'Nightly',
			stableHint: 'A nightly that people already ran, promoted by hand.',
			nightlyHint: 'The newest build of main, at most every 6 hours. Fresh, sometimes rough.'
		},
		release: {
			loading: 'Looking up the latest release …',
			failed: 'Couldn’t reach GitHub — the buttons open the releases page.',
			unknown: 'Latest release on GitHub'
		},
		needServer: 'Every app opens your own libe server.',
		needServerLink: 'Start it with Docker',
		mac: {
			title: 'macOS',
			arm64: 'Apple Silicon (arm64)',
			intel: 'On an Intel Mac?',
			intelLink: 'Download the x64 build',
			note: 'Not notarised: open libe once via right-click → Open.'
		},
		windows: {
			title: 'Windows',
			x64: 'Windows 10, 11',
			note: 'Unsigned: in SmartScreen choose “More info” → “Run anyway”.'
		},
		linux: {
			title: 'Linux',
			deb: 'Debian, Ubuntu',
			appimage: 'x86_64',
			arm: 'On ARM? Download the arm64',
			or: 'or'
		},
		phone: {
			title: 'Phone & browser',
			ios: 'iPhone & iPad',
			iosDetail: 'Safari → Add to Home Screen',
			android: 'Android & desktop browsers',
			androidDetail: 'Browser menu → Install app',
			note: 'No download: open your server’s address and add it. iPhone and iPad need HTTPS.'
		},
		docker: {
			title: 'Server',
			text: 'You need Docker with Compose. Then open http://localhost:3000 and enter the server password from .env.',
			nightly: 'follow the nightly image',
			guide: 'Self-hosting guide'
		},
		nixos: {
			title: 'NixOS',
			text: 'The desktop app as a flake, prebuilt in libe.cachix.org:',
			docs: 'NixOS guide'
		},
		all: 'All builds are on the',
		allLink: 'GitHub releases page',
		noscript: 'Without JavaScript this page shows the release it was built with.'
	}
};

export type Messages = typeof en;
