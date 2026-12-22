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
			'A planner and focus timer for your own server. Pick a few long-term quests, plan small tasks for your week, time the work, and see where your hours went.',
		downloadTitle: 'Download libe',
		downloadDescription:
			'Download the libe desktop app for macOS, Windows, and Linux, start the server with Docker, or add libe to your phone.'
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
		home: "Home screen with today's date, the next task and its Start focus button, today's tasks tagged by quest, and evening time blocks",
		plan: 'Plan screen with a backlog for each quest on the left and a column of tasks for every day of the week',
		review:
			'Weekly review showing quest hours next to weekly targets, daily totals, and each quest against its budget',
		phoneHome: 'Home screen on an iPhone with the next task and the bottom tab bar',
		phoneReview: 'Quarterly review on an iPhone showing weekly hours per quest',
		og: 'libe headline "Make room in your week for a few big goals." over a paper landscape with four flags'
	},
	hero: {
		title: 'Make room in your week for a few big goals.',
		lead: 'libe is a planner and focus timer you run on your own server. Pick a few long-term quests, plan small tasks for your week, and run a timer while you work. Later, the review shows how many hours actually went into each goal.',
		download: 'Download',
		downloadFor: {
			mac: 'Download for macOS',
			windows: 'Download for Windows',
			linux: 'Download for Linux'
		},
		selfHost: 'Host it yourself',
		note: 'Connects to your own libe server.',
		otherSystems: 'Other platforms',
		share: 'Send me the link',
		copied: 'Link copied',
		phoneNote: 'Set libe up on a computer first, then open it in your phone browser.'
	},
	/** The sample week (src/lib/week.ts holds its times and colours, in the same order). */
	week: {
		view: 'Show the week by',
		byDay: 'By day',
		byQuest: 'By quest',
		caption: 'A sample week, 19 hours',
		days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
		quests: ['Launch my idea', 'Run a half marathon', 'Write every week', 'Keep learning'],
		tasks: [
			'Narrow down the idea',
			'Read a chapter, take notes',
			'Easy 5 km',
			'Sketch the first screen',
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
		alt: 'A sample week shown as coloured time blocks. By quest: Launch my idea 11 of 10 hours, Run a half marathon 3.5 of 4, Write every week 3 of 3, Keep learning 1.5 of 2.'
	},
	statement: {
		strong: 'libe is made for one person.',
		rest: 'There are no teams or shared boards here. You plan your week and see where your hours go.'
	},
	how: {
		label: 'How it works',
		steps: [
			{
				title: 'Pick a few quests',
				text: 'A quest is a long-term goal like "Run a half marathon". Give it a colour, an emoji, and a weekly budget if you want one.'
			},
			{
				title: 'Plan the next steps',
				text: "Add small tasks to each quest. Put them on a day this week, or keep them in the backlog until you're ready."
			},
			{
				title: 'Focus on one task',
				text: 'Start a Pomodoro, a countdown, or an open stopwatch on a task. When you finish, those minutes go straight onto the task and its quest.'
			},
			{
				title: 'Check your review',
				text: 'See how many hours each quest got next to your budget, for this week and the quarter.'
			}
		]
	},
	focus: {
		title: 'Start on one device, keep going on another.',
		text: "Run a Pomodoro at your desk and take your phone with you to the kitchen. Both show the same live timer, and when you're done, the minutes are logged to that task and its quest.",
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
			text: 'Drag tasks from one day to another, pull more from each quest backlog, and let repeating tasks appear on their own.'
		},
		review: {
			title: 'See where your hours went.',
			text: 'Check each quest against its weekly budget, and compare this week or quarter with the one before.'
		}
	},
	features: {
		title: "What's in libe.",
		items: [
			{
				icon: 'house',
				title: 'Home',
				text: "Your next task, today's list, and a simple timeline for the day."
			},
			{
				icon: 'columns-3',
				title: 'Plan',
				text: 'Seven columns you can drag tasks between, a backlog for each quest, and repeating tasks.'
			},
			{
				icon: 'timer',
				title: 'Focus timer',
				text: 'Pomodoro, countdown, or stopwatch, all synced live across your paired devices.'
			},
			{
				icon: 'calendar',
				title: 'Calendar',
				text: 'Logged sessions, planned time blocks, and subscribed calendars together in one week.'
			},
			{
				icon: 'chart-column',
				title: 'Review',
				text: 'Hours per quest for the week and the quarter, compared with the one before.'
			},
			{
				icon: 'flame',
				title: 'Daily goal and streak',
				text: 'A ring fills up as you log time, and rest days let you take a break without losing your streak.'
			},
			{
				icon: 'command',
				title: 'Command palette',
				text: 'Press Ctrl K or Command K to jump to any page, quest, or task.'
			},
			{
				icon: 'bell',
				title: 'Notifications',
				text: "Lets you know when a focus phase ends, and puts today's open tasks on the app icon."
			}
		]
	},
	phone: {
		title: 'Made for your phone too.',
		text: 'On a phone, libe shows less at once and opens details when you tap. Add it to your Home Screen to open it full screen, get notifications, and still see an offline page if the server is down.',
		points: ['iPhone, iPad, and Android', 'macOS, Windows, and Linux', 'English and German']
	},
	selfHost: {
		title: 'Your server, your database.',
		text: 'libe runs as a server backed by Postgres. Your browser, phone, and desktop app all talk to it, and your data stays in your database.',
		points: [
			{
				icon: 'user-round-x',
				title: 'No accounts',
				text: 'Pair a new device with a 6-digit code from one you already use.'
			},
			{
				icon: 'lock',
				title: 'No tracking',
				text: 'libe collects no usage data and never talks to an external cloud.'
			},
			{
				icon: 'server',
				title: 'One Docker image',
				text: 'Works on amd64 and arm64, and Compose starts it right next to Postgres 17.'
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
		title: 'Start with a fresh week.',
		text: 'libe is free and runs on your own server.',
		download: 'Download libe',
		github: 'View on GitHub'
	},
	faq: {
		title: 'Common questions.',
		items: [
			{
				question: 'Is there a hosted version?',
				answer: 'No. There is no libe cloud and nothing to pay for. You run the server yourself.'
			},
			{
				question: 'What do I need to run it?',
				answer:
					'Any amd64 or arm64 machine with Docker and Compose, whether that is a box at home or a small VPS. Compose starts libe alongside Postgres 17, and the guide walks through HTTPS, updates, and backups.',
				link: { to: 'guide', label: 'Read the self-hosting guide' }
			},
			{
				question: 'Why are there no accounts?',
				answer:
					'Your devices are the login. The first one signs in with the server password from .env, and any other device pairs with a 6-digit code or QR code from one you already use. You can rename or revoke devices anytime in Settings.'
			},
			{
				question: 'Does it work on my phone?',
				answer:
					'Yes, right in the browser. On an iPhone or iPad, open your server address in Safari and tap Add to Home Screen to get full-screen mode and notifications on iOS 16.4 or newer, as long as your server uses HTTPS. On Android, you can install it straight from the browser menu.',
				link: { to: 'iphone', label: 'Set up the Home Screen app' }
			},
			{
				question: 'What happens if my server is offline?',
				answer:
					"Your plan and logged time live in the server's database, so libe needs a connection to it. While the server is unreachable, the app shows an offline page."
			},
			{
				question: 'How do backups work?',
				answer:
					'Everything lives in Postgres. An optional Compose file backs up the database before every start and once a day, keeping the last 14 backups. Just make sure you also copy them to another drive or machine.',
				link: { to: 'backups', label: 'Backups in the guide' }
			},
			{
				question: 'Can more than one person use the same server?',
				answer:
					'No, libe is meant for one person. Every paired device sees the exact same plan and history, so anyone else should run their own server.'
			},
			{
				question: 'Do I need the desktop app?',
				answer:
					'Not at all, a browser is plenty. The desktop app just puts your server in its own window, keeps you signed in through your system keychain, and updates itself in the background.'
			}
		]
	},
	notFound: {
		title: 'Page not found · libe',
		heading: "There's nothing here.",
		text: "The link might be outdated, or there's a typo in the address.",
		home: 'Back to home'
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
			nightlyHint: 'Fresh from main at most every 6 hours. Might have bugs.'
		},
		release: {
			loading: 'Looking up the latest release',
			failed: "Couldn't reach GitHub. The buttons below take you to the releases page instead.",
			unknown: 'Latest release on GitHub'
		},
		mac: {
			title: 'macOS',
			arm64: 'Apple Silicon (arm64)',
			intel: 'On an Intel Mac?',
			intelLink: 'Download the x64 build',
			note: "Apple hasn't notarized libe, so right-click the app and click Open the first time you launch it."
		},
		windows: {
			title: 'Windows',
			x64: 'Windows 10, 11',
			note: "The installer isn't signed. If Windows SmartScreen pops up, click More info and then Run anyway."
		},
		linux: {
			title: 'Linux',
			deb: 'Debian, Ubuntu',
			appimage: 'x86_64',
			arm: 'On ARM? Download the arm64',
			or: 'or'
		},
		phone: {
			title: 'Phone and browser',
			ios: 'iPhone and iPad',
			iosDetail: 'In Safari, tap Share, then Add to Home Screen',
			android: 'Android and desktop browsers',
			androidDetail: 'Install right from the browser menu',
			note: "Nothing to download here. Just open your server's address in the browser and add libe from there. On iPhone and iPad, your server needs HTTPS."
		},
		docker: {
			title: 'Server',
			text: "You'll need Docker with Compose. Once it's up, open http://localhost:3000 and sign in with the server password from .env.",
			nightly: 'use the nightly image',
			guide: 'Self-hosting guide'
		},
		nixos: {
			title: 'NixOS',
			text: 'The desktop app ships as a Nix flake, with prebuilt release binaries cached on libe.cachix.org.',
			docs: 'NixOS guide'
		},
		all: 'Every build is on the',
		allLink: 'GitHub releases page',
		noscript:
			'Without JavaScript, this page shows whichever release was current when the site was built.'
	}
};

export type Messages = typeof en;
