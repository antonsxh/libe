/**
 * English copy of the site, the source of truth: `de.ts` is typed `Messages`, so a missing or
 * extra key fails `bun run check`. Words follow the app (quest, task, backlog, focus, review,
 * pair). Written to the unslop rules: no dashes as punctuation, no arrows in prose, plain words.
 */
export const en = {
	locale: 'en',
	intl: 'en-US',
	language: { name: 'English', label: 'Language' },
	meta: {
		homeTitle: 'libe · Self-hosted planner and focus timer',
		homeDescription:
			'Run libe on your own server. Choose a few long-term quests, schedule small tasks across your week, track focus time, and see where your hours go.',
		downloadTitle: 'Download libe',
		downloadDescription:
			'Get the libe desktop app for macOS, Windows, and Linux, run the server with Docker, or add libe to your phone.'
	},
	nav: {
		skip: 'Skip to content',
		home: 'libe home page',
		main: 'Main',
		menu: 'Menu',
		how: 'How it works',
		features: 'Features',
		selfHost: 'Self-hosting',
		faq: 'FAQ',
		github: 'GitHub',
		download: 'Download'
	},
	shots: {
		home: "Home screen showing today's date, the next task with a Start focus button, today's tasks with quest tags, and evening time blocks",
		plan: 'Plan screen showing a backlog per quest on the left and a task column for each day of the week',
		review:
			'Weekly review showing quest hours against weekly targets, daily totals, and hours per quest against its budget',
		phoneHome: 'Home screen on iPhone with the next task and bottom tab bar',
		phoneReview: 'Quarterly review on iPhone showing weekly hours per quest',
		og: 'libe headline "Build your week around a few real goals." above a week of coloured time blocks'
	},
	hero: {
		title: 'Build your week around a few real goals.',
		lead: 'libe is a planner and focus timer you host yourself. Pick a handful of long-term quests, drop small tasks onto your week, and time the work. Your review shows how many hours actually went into each goal.',
		download: 'Download',
		downloadFor: {
			mac: 'Download for macOS',
			windows: 'Download for Windows',
			linux: 'Download for Linux'
		},
		selfHost: 'Self-host it',
		note: 'Connects to your own libe server.',
		otherSystems: 'Other platforms',
		share: 'Send me the link',
		copied: 'Link copied',
		phoneNote: 'Set up libe on a computer first, then open it in your phone browser.'
	},
	/** The hero's sample week (src/lib/week.ts holds its times and colours, in the same order). */
	week: {
		view: 'Show the week by',
		byDay: 'By day',
		byQuest: 'By quest',
		caption: 'A sample week, 19 hours',
		days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
		quests: ['Launch my idea', 'Run a half marathon', 'Write every week', 'Keep learning'],
		tasks: [
			'Map the ideas worth pursuing',
			'Read a chapter, take notes',
			'Easy 5 km',
			'Sketch the onboarding flow',
			"Draft this week's essay",
			'Outline the landing page',
			'Track intervals',
			'Watch one talk',
			'Ask three friends for feedback',
			'Build the first prototype',
			'Long run at an easy pace',
			'Edit the essay'
		],
		hours: (h: number) => `${h} h`,
		budget: (h: number) => `of ${h} h`,
		alt: 'A sample week as coloured time blocks. By quest: Launch my idea 11 of 10 hours, Run a half marathon 3.5 of 4, Write every week 3 of 3, Keep learning 1.5 of 2.'
	},
	statement: {
		strong: 'libe is built for one person.',
		rest: 'No team workspaces, no shared boards, no status updates. Just your week and your hours.'
	},
	how: {
		label: 'How it works',
		steps: [
			{
				title: 'Pick a few quests',
				text: 'A quest is a long-term goal like "Run a half marathon". Give it a colour, an emoji, and a weekly hour budget if you want one.'
			},
			{
				title: 'Break down the next steps',
				text: 'Add small tasks to each quest. Put them on a specific day this week or leave them in the quest backlog for later.'
			},
			{
				title: 'Time one task at a time',
				text: 'Run a Pomodoro, countdown, or stopwatch on a task. When you finish, the logged minutes count toward that task and its quest.'
			},
			{
				title: 'Check the review',
				text: 'See hours per quest side by side with your budget across the current week and quarter.'
			}
		]
	},
	focus: {
		title: 'Start on one screen, keep up on another.',
		text: 'Start a Pomodoro at your desk and grab your phone on the way to the kitchen. Both show the live timer, and the minutes land on the task quest when the session wraps.',
		quest: 'Run a half marathon',
		questShort: 'Half marathon',
		task: 'Easy 5 km. Leave the headphones at home.',
		round: 'Round 1 of 4',
		pause: 'Pause',
		complete: 'Complete',
		logged: '+25 min · Run a half marathon'
	},
	showcase: {
		plan: {
			title: 'Seven days side by side.',
			text: 'Move tasks between days with drag and drop, pull items from each quest backlog, and let recurring tasks show up on their scheduled days.'
		},
		review: {
			title: 'Track where your time goes.',
			text: 'Compare hours per quest against your set budget, and check how this week or quarter stacks up against the previous one.'
		}
	},
	features: {
		title: 'What is inside.',
		items: [
			{
				icon: 'house',
				title: 'Home',
				text: 'Your next task, what is left for today, and a timeline for the day.'
			},
			{
				icon: 'columns-3',
				title: 'Plan',
				text: 'Seven day columns with drag and drop, per-quest backlogs, and recurring tasks.'
			},
			{
				icon: 'timer',
				title: 'Focus timer',
				text: 'Pomodoro, countdown, and stopwatch modes synced across your connected devices.'
			},
			{
				icon: 'calendar',
				title: 'Calendar',
				text: 'View logged sessions, planned time blocks, and subscribed calendars in a weekly view.'
			},
			{
				icon: 'chart-column',
				title: 'Review',
				text: 'Weekly and quarterly quest hours compared with the prior period.'
			},
			{
				icon: 'flame',
				title: 'Daily goal and streak',
				text: 'A progress ring fills as you log focus time, while rest days keep your streak intact.'
			},
			{
				icon: 'command',
				title: 'Command palette',
				text: 'Hit Ctrl K or Command K to jump straight to a page, quest, or task.'
			},
			{
				icon: 'bell',
				title: 'Notifications',
				text: "Alerts when a focus session ends and shows today's remaining tasks on the app badge."
			}
		]
	},
	phone: {
		title: 'Fits in your pocket too.',
		text: 'The mobile layout keeps things compact and opens details when you tap. Pin it to your Home Screen for full-screen mode, notifications, and an offline fallback screen.',
		points: ['iPhone, iPad, and Android', 'macOS, Windows, and Linux', 'English and German']
	},
	selfHost: {
		title: 'Your server, your database.',
		text: 'libe runs as a server paired with Postgres. Your browser, phone, and desktop app talk to that server, and your data stays in your database.',
		points: [
			{
				icon: 'user-round-x',
				title: 'No accounts',
				text: 'Pair a new device using a 6-digit code generated on an already paired device.'
			},
			{
				icon: 'lock',
				title: 'No tracking',
				text: 'No analytics scripts, no telemetry, and no external cloud service.'
			},
			{
				icon: 'server',
				title: 'Single Docker image',
				text: 'Available for amd64 and arm64, running alongside Postgres 17 via Compose.'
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
		title: 'Start with a clean week.',
		text: 'Free to use and runs on hardware or a server you own.',
		download: 'Download libe',
		github: 'View on GitHub'
	},
	faq: {
		title: 'Common questions.',
		items: [
			{
				question: 'Is there a hosted version?',
				answer: 'No. There is no hosted libe cloud and no paid plan. You run the server yourself.'
			},
			{
				question: 'What do I need to run it?',
				answer:
					'Any amd64 or arm64 machine that runs Docker and Compose, whether at home or on a small VPS. Compose starts libe with Postgres 17. Check the self-hosting guide for HTTPS, upgrades, and backups.',
				link: { to: 'guide', label: 'Read the self-hosting guide' }
			},
			{
				question: 'Why are there no accounts?',
				answer:
					'Paired devices handle access. The first device signs in with the server secret from .env, and extra devices pair via a 6-digit code or QR code from a trusted device. You can rename or revoke devices in Settings.'
			},
			{
				question: 'Does it work on my phone?',
				answer:
					'Yes, through the browser. On iPhone or iPad, open your server URL in Safari and tap Add to Home Screen for full-screen mode and notifications on iOS 16.4 or later. HTTPS is required for that. On Android, install it from the browser menu.',
				link: { to: 'iphone', label: 'Set up the Home Screen app' }
			},
			{
				question: 'What happens if the server is offline?',
				answer:
					'Because your schedule and logs live in the server database, libe cannot sync while unreachable and shows an offline page instead.'
			},
			{
				question: 'How do backups work?',
				answer:
					'All data sits in Postgres. An optional Compose setup takes backups before startup and once a day, keeping the last 14 snapshots. Make sure you also copy backups off the machine or onto another drive.',
				link: { to: 'backups', label: 'Backups in the guide' }
			},
			{
				question: 'Can multiple people use one server?',
				answer:
					'No, libe is single-user. Every paired device shares the same workspace, so another person should run their own instance.'
			},
			{
				question: 'Do I need the desktop app?',
				answer:
					'No, a browser works fine. The desktop app wraps your server in a native window, stores sign-in state in the OS keychain, and handles updates automatically.'
			}
		]
	},
	notFound: {
		title: 'Page not found · libe',
		heading: 'Nothing here.',
		text: 'Check the URL for typos or head back to the start page.',
		home: 'Go to the home page'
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
			nightlyHint: 'Built from main up to every 6 hours. Expect rough edges.'
		},
		release: {
			loading: 'Fetching latest release',
			failed: 'Could not reach GitHub. Use the buttons to open the releases page.',
			unknown: 'Latest release on GitHub'
		},
		mac: {
			title: 'macOS',
			arm64: 'Apple Silicon (arm64)',
			intel: 'Using an Intel Mac?',
			intelLink: 'Download the x64 build',
			note: 'libe is not notarized by Apple. Right-click the app and choose Open on first launch.'
		},
		windows: {
			title: 'Windows',
			x64: 'Windows 10, 11',
			note: 'The installer is unsigned. If SmartScreen appears, select More info and then Run anyway.'
		},
		linux: {
			title: 'Linux',
			deb: 'Debian, Ubuntu',
			appimage: 'x86_64',
			arm: 'Need ARM? Download the arm64',
			or: 'or'
		},
		phone: {
			title: 'Phone and browser',
			ios: 'iPhone and iPad',
			iosDetail: 'In Safari, tap Share and choose Add to Home Screen',
			android: 'Android and desktop browsers',
			androidDetail: 'Install from the browser menu',
			note: 'No installer needed. Open your server address in the browser and add it from there. iPhone and iPad require HTTPS.'
		},
		docker: {
			title: 'Server',
			text: 'Requires Docker with Compose. Once running, open http://localhost:3000 and sign in with the secret from .env.',
			nightly: 'use the nightly image',
			guide: 'Self-hosting guide'
		},
		nixos: {
			title: 'NixOS',
			text: 'Available as a Nix flake for the desktop app, with prebuilt release binaries on libe.cachix.org.',
			docs: 'NixOS guide'
		},
		all: 'Find every build on the',
		allLink: 'GitHub releases page',
		noscript: 'Without JavaScript, this page lists the release from build time.'
	}
};

export type Messages = typeof en;
