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
		homeTitle: 'libe · A planner and focus timer for your own server',
		homeDescription:
			'libe is a planner and focus timer that runs on your own server. Pick a few long-term goals, put small tasks on your week, time them and see where your hours went.',
		downloadTitle: 'Download libe',
		downloadDescription:
			'Download the libe desktop app for macOS, Windows and Linux, run the server with Docker or add libe to your phone.'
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
		home: "The Home page: the date, the next task with a Start focus button, today's tasks with their quests, and the evening's time blocks",
		plan: 'The Plan page: a backlog per quest on the left and one column of tasks for each day of the week',
		review:
			"The weekly review: hours per quest against the target, hours per day, and each quest's hours against its budget",
		phoneHome: 'Home on an iPhone, with the next task and the tab bar',
		phoneReview: 'The quarterly review on an iPhone, with quest hours per week',
		og: 'libe: "Plan your week around a few big goals." above the Home page with the next task and its Start focus button'
	},
	hero: {
		badge: (version: string) => `libe ${version} is available`,
		badgeFallback: 'Desktop apps for macOS, Windows and Linux',
		title: 'Plan your week around a few big goals.',
		lead: 'libe is a planner and focus timer that runs on your own server. You pick a few long-term goals, put small tasks on the days of your week and time each one. The review shows how many hours went into each goal.',
		download: 'Download',
		downloadFor: {
			mac: 'Download for macOS',
			windows: 'Download for Windows',
			linux: 'Download for Linux'
		},
		selfHost: 'Host it yourself',
		note: 'The app connects to your own libe server.',
		otherSystems: 'Other systems',
		share: 'Send me the link',
		copied: 'Link copied',
		phoneNote: 'You set libe up on a computer. Then it runs on your phone in the browser.'
	},
	statement: {
		strong: "libe is for one person's goals.",
		rest: 'There are no teams and no shared boards. You plan your own week, and the numbers count your own hours.'
	},
	how: {
		label: 'How it works',
		steps: [
			{
				title: 'Pick a few quests',
				text: 'A quest is a long-term goal such as "Run a half marathon". It has a colour, an emoji and an optional weekly time budget.'
			},
			{
				title: 'Plan your days',
				text: "Give each quest small next steps. Put each task on a day of the week or keep it in the quest's backlog."
			},
			{
				title: 'Focus on one task',
				text: "Start a Pomodoro, a countdown or a stopwatch on a task. libe logs every minute to the task's quest."
			},
			{
				title: 'Review the week',
				text: 'The review shows the hours per quest next to each budget, for the week and for the quarter.'
			}
		]
	},
	focus: {
		label: 'Focus',
		title: 'One timer on all your devices.',
		text: "Start a Pomodoro on your computer and take your phone to the kitchen: it shows the same time. When the phase ends, the minutes go to the task's quest.",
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
			label: 'Plan',
			title: 'Your week in seven columns.',
			text: 'Drag tasks between days. Unscheduled tasks wait in a backlog per quest, and repeating tasks appear on their days by themselves.'
		},
		review: {
			label: 'Review',
			title: 'See where your hours went.',
			text: "The review compares each quest's hours with its budget and with the week or quarter before."
		}
	},
	features: {
		label: 'Features',
		title: 'What libe does.',
		items: [
			{
				icon: 'house',
				title: 'Home',
				text: "The next task, today's list and a timeline of the day."
			},
			{
				icon: 'columns-3',
				title: 'Plan',
				text: 'The week as columns with drag and drop, a backlog per quest and repeating tasks.'
			},
			{
				icon: 'timer',
				title: 'Focus timer',
				text: 'Pomodoro, countdown or stopwatch. A timer you start on one device runs on all of them.'
			},
			{
				icon: 'calendar',
				title: 'Calendar',
				text: 'Logged time, planned time blocks and the calendars you subscribe to, in one week.'
			},
			{
				icon: 'chart-column',
				title: 'Review',
				text: 'Hours per quest for the week and the quarter, compared with the period before.'
			},
			{
				icon: 'flame',
				title: 'Daily goal and streak',
				text: 'A ring fills as you log time. Rest days keep your streak.'
			},
			{
				icon: 'command',
				title: 'Command palette',
				text: 'Press Ctrl K or Command K to open any page, quest or task.'
			},
			{
				icon: 'bell',
				title: 'Notifications',
				text: "libe tells you when a focus phase ends and puts today's open tasks on the app icon."
			}
		]
	},
	phone: {
		label: 'Phone',
		title: 'libe works on your phone.',
		text: 'On a phone libe shows less and opens details when you tap. Add it to your Home Screen and it opens full screen, sends notifications and has an offline page.',
		points: ['iPhone, iPad and Android', 'macOS, Windows and Linux', 'English and German']
	},
	selfHost: {
		label: 'Self-hosting',
		title: 'libe runs on your server.',
		text: 'libe is one server with a Postgres database. The browser, your phone and the desktop app all connect to it, and your data stays in that database.',
		points: [
			{
				icon: 'user-round-x',
				title: 'No accounts',
				text: 'You pair a new device with a 6-digit code from a device you already use.'
			},
			{
				icon: 'lock',
				title: 'No analytics',
				text: 'libe collects no usage data and has no cloud service behind it.'
			},
			{
				icon: 'server',
				title: 'One Docker image',
				text: 'Built for amd64 and arm64. Compose starts it together with Postgres 17.'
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
		text: 'libe is free and runs on your own server.',
		download: 'Download libe',
		github: 'View on GitHub'
	},
	faq: {
		label: 'FAQ',
		title: 'Before you start.',
		items: [
			{
				question: 'Is there a hosted version?',
				answer:
					'No. libe runs only on a server you control, and there is no libe cloud service. It is free.'
			},
			{
				question: 'What do I need to run it?',
				answer:
					'A computer that runs Docker with Compose, on amd64 or arm64. It can sit at home or be a small rented server. Compose starts libe together with Postgres 17, and the self-hosting guide covers HTTPS, updates and backups.',
				link: { to: 'guide', label: 'Read the self-hosting guide' }
			},
			{
				question: 'Why are there no accounts?',
				answer:
					'Your devices are the sign-in. The first one signs in with the server password from .env, and you pair every other device with a 6-digit code or a QR code from one you already use. In Settings you can rename or remove devices.'
			},
			{
				question: 'Does it work on my phone?',
				answer:
					'Yes, in the browser. On iPhone and iPad add libe to the Home Screen from Safari: it then opens full screen and, from iOS 16.4, sends notifications. That needs your server on HTTPS. On Android install it from the browser menu.',
				link: { to: 'iphone', label: 'Set up the Home Screen app' }
			},
			{
				question: 'What happens when my server is off?',
				answer:
					"libe needs its server, because your plan lives in its database. While it can't be reached, the apps show an offline page."
			},
			{
				question: 'How do I make backups?',
				answer:
					'Everything is in Postgres. An optional Compose file backs up the database before every start and once a day and keeps the last 14 backups. Copy them to a second disk or another machine too.',
				link: { to: 'backups', label: 'Backups in the guide' }
			},
			{
				question: 'Can two people share one server?',
				answer:
					'libe is for one person. Every paired device sees the same plan, so a second person runs their own server.'
			},
			{
				question: 'Do I need the desktop app?',
				answer:
					'No, the browser is enough. The desktop app is a window around your server that keeps you signed in through the system keychain and updates itself.'
			}
		]
	},
	notFound: {
		title: 'Page not found · libe',
		heading: 'This page does not exist.',
		text: 'The link may be old, or the address has a typo.',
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
			nightlyHint: 'Nightly builds come from main, at most every 6 hours. They can have bugs.'
		},
		release: {
			loading: 'Loading the latest release',
			failed: "GitHub didn't answer. The buttons open the releases page.",
			unknown: 'Latest release on GitHub'
		},
		mac: {
			title: 'macOS',
			arm64: 'Apple Silicon (arm64)',
			intel: 'On an Intel Mac?',
			intelLink: 'Download the x64 build',
			note: "Apple hasn't notarized libe. Open it the first time with right-click and Open."
		},
		windows: {
			title: 'Windows',
			x64: 'Windows 10, 11',
			note: "The installer isn't signed. If SmartScreen warns you, click More info and then Run anyway."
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
			iosDetail: 'In Safari tap Share, then Add to Home Screen',
			android: 'Android and desktop browsers',
			androidDetail: 'Install from the browser menu',
			note: "There is nothing to download. Open your server's address and add libe from there. iPhone and iPad need HTTPS."
		},
		docker: {
			title: 'Server',
			text: 'You need Docker with Compose. Then open http://localhost:3000 and enter the server password from .env.',
			nightly: 'use the nightly image',
			guide: 'Self-hosting guide'
		},
		nixos: {
			title: 'NixOS',
			text: 'The desktop app as a Nix flake. Release builds come prebuilt from libe.cachix.org.',
			docs: 'NixOS guide'
		},
		all: 'All builds are on the',
		allLink: 'GitHub releases page',
		noscript: 'Without JavaScript this page shows the release it was built with.'
	}
};

export type Messages = typeof en;
