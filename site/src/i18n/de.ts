/**
 * Deutsche Texte der Site — gleiche Schlüssel wie `en.ts` (Typ `Messages`). Informelles „du“,
 * typografische Anführungszeichen „…“, Gedankenstrich –. Begriffe wie in der App: Quests,
 * Aufgaben, Fokus, Rückblick, koppeln.
 */
import type { Messages } from './en.ts';

export const de: Messages = {
	locale: 'de',
	intl: 'de-DE',
	language: { short: 'DE', switchLabel: 'Read in English' },
	meta: {
		homeTitle: 'libe · Plane deine Woche um das, was zählt',
		homeDescription:
			'libe ist ein Planer mit Fokus-Timer für deinen eigenen Server: ein paar langfristige Quests, kleine Schritte in deiner Woche, eine Aufgabe nach der anderen – und ein ehrlicher Blick darauf, wohin deine Stunden gingen.',
		downloadTitle: 'libe herunterladen',
		downloadDescription:
			'Lade libe für macOS, Windows und Linux, betreibe den Server mit Docker oder leg ihn auf den Home-Bildschirm deines Handys.'
	},
	nav: {
		skip: 'Zum Inhalt springen',
		home: 'libe – Startseite',
		main: 'Hauptnavigation',
		how: 'So geht’s',
		features: 'Funktionen',
		selfHost: 'Self-Hosting',
		github: 'GitHub',
		download: 'Download'
	},
	shots: {
		home: 'Start in libe: das heutige Datum, eine Karte „Als Nächstes“ mit Fokus starten, die Aufgaben von heute in den Farben ihrer Quests und der Tagesplan mit der aktuellen Uhrzeit',
		plan: 'Die Seite „Planen“: ein Backlog nach Quests gruppiert und eine Spalte mit Aufgaben pro Wochentag',
		review:
			'Der Wochenrückblick: Quest-Stunden gegen das Ziel, Stunden pro Tag und Stunden pro Quest gegen das jeweilige Budget',
		phoneHome: 'Start auf einem iPhone, mit der Karte „Als Nächstes“ und der Tab-Leiste',
		phoneReview:
			'Der Quartalsrückblick auf einem iPhone: drei Kennzahlen und Quest-Stunden pro Woche'
	},
	hero: {
		badge: (version) => `libe ${version} ist da`,
		badgeFallback: 'Desktop-Apps für macOS, Windows und Linux',
		title: 'Plane deine Woche um das, was zählt.',
		lead: 'libe ist ein ruhiger Planer mit Fokus-Timer für deinen eigenen Server. Such dir ein paar langfristige Ziele aus, leg kleine Schritte in deine Woche, arbeite an einem nach dem anderen – und sieh genau, wohin deine Stunden gingen.',
		download: 'Herunterladen',
		selfHost: 'In 3 Befehlen selbst hosten'
	},
	statement: {
		strong: 'Ein Planer für die Ziele eines Menschen, nicht für den Backlog eines Teams.',
		rest: 'Wenige Quests, kleine Schritte, echte Zeit – und nichts, das deine Aufmerksamkeit um ihrer selbst willen will.'
	},
	how: {
		label: 'So geht’s',
		steps: [
			{
				title: 'Such dir ein paar Quests aus',
				text: 'Langfristige Ziele – „Halbmarathon laufen“, „Meine Idee starten“ – jedes mit Farbe, Emoji und einem optionalen Zeitbudget pro Woche.'
			},
			{
				title: 'Plane deine Tage',
				text: 'Gib jeder Quest kleine nächste Schritte und leg sie auf die Wochentage – oder in den Backlog.'
			},
			{
				title: 'Fokus',
				text: 'Starte einen Pomodoro, einen Countdown oder eine offene Stoppuhr für eine Aufgabe. Jede Minute wird auf ihre Quest gebucht.'
			},
			{
				title: 'Rückblick',
				text: 'Sieh, wohin die Woche und das Quartal gingen – pro Quest und gegen deine Budgets.'
			}
		]
	},
	showcase: {
		plan: {
			label: 'Planen',
			title: 'Deine Woche, in Spalten.',
			text: 'Zieh Aufgaben auf die Tage, behalte den Rest im Backlog jeder Quest, und wiederkehrende Aufgaben kommen von selbst zurück.'
		},
		review: {
			label: 'Rückblick',
			title: 'Sieh, wohin die Zeit ging.',
			text: 'Woche und Quartal, pro Quest, gegen deine Budgets und verglichen mit der Zeit davor. Zahlen nur dort, wo sie helfen.'
		}
	},
	features: {
		label: 'Funktionen',
		title: 'Alles für eine fokussierte Woche.',
		items: [
			{
				icon: 'house',
				title: 'Start',
				text: 'Der nächste Schritt, die Aufgaben von heute in einer Liste und eine kleine Zeitleiste des Tages.'
			},
			{
				icon: 'columns-3',
				title: 'Planen',
				text: 'Die Woche als Spalten mit Drag & Drop, ein Backlog pro Quest, wiederkehrende Aufgaben.'
			},
			{
				icon: 'timer',
				title: 'Fokus-Timer',
				text: 'Pomodoro, Countdown oder offen – live synchron auf deinen Geräten.'
			},
			{
				icon: 'calendar',
				title: 'Kalender',
				text: 'Erfasste Zeit, geplante Blöcke und abonnierte Kalender in einer Woche.'
			},
			{
				icon: 'chart-column',
				title: 'Rückblick',
				text: 'Woche und Quartal, pro Quest, verglichen mit der Zeit davor.'
			},
			{
				icon: 'flame',
				title: 'Tagesziel und Serien',
				text: 'Ein Ring, der sich beim Arbeiten füllt – Ruhetage halten die Serie.'
			},
			{
				icon: 'command',
				title: 'Befehlspalette',
				text: '⌘K oder Strg K springt zu jeder Seite, Quest oder Aufgabe.'
			},
			{
				icon: 'bell',
				title: 'Benachrichtigungen',
				text: 'Ein Hinweis, wenn eine Fokus-Phase endet, und ein Zähler mit den offenen Aufgaben von heute.'
			}
		]
	},
	phone: {
		label: 'Überall',
		title: 'Fürs Handy gemacht, genauso wie für den Schreibtisch.',
		text: 'Auf dem Handy siehst du weniger, Details sind einen Tipp entfernt. Leg libe auf deinen Home-Bildschirm und es öffnet sich wie jede andere App – mit Benachrichtigungen und einer Offline-Seite.',
		points: ['iPhone, iPad und Android', 'macOS, Windows und Linux', 'Deutsch und Englisch']
	},
	selfHost: {
		label: 'Self-Hosting',
		title: 'Deins, auf deinem eigenen Server.',
		text: 'libe ist ein kleiner Server mit Postgres dahinter. Jede App ist ein Fenster darauf, und deine Daten liegen an genau einem Ort: bei dir.',
		points: [
			{
				icon: 'user-round-x',
				title: 'Keine Konten',
				text: 'Deine Geräte sind der Login – ein neues koppelst du mit einem 6-stelligen Code.'
			},
			{
				icon: 'lock',
				title: 'Kein Tracking, keine Cloud',
				text: 'Nichts verlässt deinen Server. Niemand sitzt dazwischen.'
			},
			{
				icon: 'server',
				title: 'Ein Container',
				text: 'Ein Image für amd64 und arm64, Postgres 17 daneben.'
			}
		],
		code: [
			'git clone https://github.com/antonsxh/libe.git && cd libe',
			'cp .env.example .env    # LIBE_SETUP_SECRET setzen',
			'docker compose up -d'
		],
		guide: 'Zur Self-Hosting-Anleitung'
	},
	cta: {
		title: 'Fang mit einer leeren Woche an.',
		text: 'Kostenlos, selbst gehostet und für immer deins.',
		download: 'libe herunterladen',
		github: 'Auf GitHub ansehen'
	},
	footer: {
		note: 'libe ist ein privates Projekt.',
		links: {
			source: 'GitHub',
			releases: 'Releases',
			guide: 'Self-Hosting',
			nixos: 'NixOS',
			desktop: 'Desktop-App'
		}
	},
	copy: { copy: 'Kopieren', copied: 'Kopiert', label: 'In die Zwischenablage kopieren' },
	dl: {
		title: 'libe herunterladen',
		channel: {
			label: 'Release-Kanal',
			stable: 'Stable',
			nightly: 'Nightly',
			stableHint: 'Ein Nightly, den schon Leute genutzt haben, von Hand befördert.',
			nightlyHint: 'Der neueste Stand von main, höchstens alle 6 Stunden. Frisch, manchmal holprig.'
		},
		release: {
			loading: 'Neuestes Release wird gesucht …',
			failed: 'GitHub ist nicht erreichbar – die Buttons öffnen die Releases-Seite.',
			unknown: 'Neuestes Release auf GitHub'
		},
		needServer: 'Jede App öffnet deinen eigenen libe-Server.',
		needServerLink: 'Starte ihn mit Docker',
		mac: {
			title: 'macOS',
			arm64: 'Apple Silicon (arm64)',
			intel: 'Mac mit Intel?',
			intelLink: 'Lade die x64-Version',
			note: 'Nicht notarisiert: Öffne libe beim ersten Mal per Rechtsklick → Öffnen.'
		},
		windows: {
			title: 'Windows',
			x64: 'Windows 10, 11',
			note: 'Nicht signiert: Wähle in SmartScreen „Weitere Informationen“ → „Trotzdem ausführen“.'
		},
		linux: {
			title: 'Linux',
			deb: 'Debian, Ubuntu',
			appimage: 'x86_64',
			arm: 'ARM? Lade die arm64-Version als',
			or: 'oder'
		},
		phone: {
			title: 'Handy & Browser',
			ios: 'iPhone & iPad',
			iosDetail: 'Safari → Zum Home-Bildschirm',
			android: 'Android & Desktop-Browser',
			androidDetail: 'Browsermenü → App installieren',
			note: 'Kein Download: Öffne die Adresse deines Servers und füg sie hinzu. iPhone und iPad brauchen HTTPS.'
		},
		docker: {
			title: 'Server',
			text: 'Du brauchst Docker mit Compose. Öffne dann http://localhost:3000 und gib das Server-Passwort aus der .env ein.',
			nightly: 'dem Nightly-Image folgen',
			guide: 'Self-Hosting-Anleitung'
		},
		nixos: {
			title: 'NixOS',
			text: 'Die Desktop-App als Flake, vorgebaut in libe.cachix.org:',
			docs: 'NixOS-Anleitung'
		},
		all: 'Alle Builds findest du auf der',
		allLink: 'Releases-Seite auf GitHub',
		noscript: 'Ohne JavaScript zeigt diese Seite das Release, mit dem sie gebaut wurde.'
	}
};
