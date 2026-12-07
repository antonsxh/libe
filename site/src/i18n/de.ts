/**
 * Deutsche Texte der Site, gleiche Schlüssel wie `en.ts` (Typ `Messages`). Informelles "du",
 * Begriffe wie in der App (Quest, Aufgabe, Backlog, Fokus, Rückblick, Zeitblock, koppeln).
 * Nach den Unslop-Regeln geschrieben: keine Gedankenstriche, keine Pfeile im Text, gerade
 * Anführungszeichen.
 */
import type { Messages } from './en.ts';

export const de: Messages = {
	locale: 'de',
	intl: 'de-DE',
	language: { name: 'Deutsch', label: 'Sprache' },
	meta: {
		homeTitle: 'libe · Planer und Fokus-Timer für deinen eigenen Server',
		homeDescription:
			'libe ist ein Planer mit Fokus-Timer, der auf deinem eigenen Server läuft. Du wählst ein paar langfristige Ziele, verteilst kleine Aufgaben auf deine Woche, misst die Zeit und siehst, wohin deine Stunden gegangen sind.',
		downloadTitle: 'libe herunterladen',
		downloadDescription:
			'Lade die Desktop-App von libe für macOS, Windows und Linux, starte den Server mit Docker oder leg libe auf dein Handy.'
	},
	nav: {
		skip: 'Zum Inhalt springen',
		home: 'Startseite von libe',
		main: 'Hauptnavigation',
		menu: 'Menü',
		how: 'So funktioniert es',
		features: 'Funktionen',
		selfHost: 'Selbst hosten',
		faq: 'FAQ',
		github: 'GitHub',
		download: 'Herunterladen'
	},
	shots: {
		home: 'Die Startseite: das Datum, die nächste Aufgabe mit dem Button Fokus starten, die Aufgaben von heute mit ihren Quests und die Zeitblöcke des Abends',
		plan: 'Die Seite Planen: links ein Backlog pro Quest, daneben eine Spalte mit Aufgaben für jeden Wochentag',
		review:
			'Der Wochenrückblick: Stunden pro Quest gegen das Ziel, Stunden pro Tag und die Stunden jeder Quest gegen ihr Budget',
		phoneHome: 'Die Startseite auf einem iPhone, mit der nächsten Aufgabe und der Tab-Leiste',
		phoneReview: 'Der Quartalsrückblick auf einem iPhone, mit den Quest-Stunden pro Woche',
		og: 'libe: "Plane deine Woche um ein paar große Ziele." über der Startseite mit der nächsten Aufgabe und dem Button Fokus starten'
	},
	hero: {
		badge: (version) => `libe ${version} ist erschienen`,
		badgeFallback: 'Desktop-Apps für macOS, Windows und Linux',
		title: 'Plane deine Woche um ein paar große Ziele.',
		lead: 'libe ist ein Planer mit Fokus-Timer, der auf deinem eigenen Server läuft. Du wählst ein paar langfristige Ziele, verteilst kleine Aufgaben auf die Tage deiner Woche und misst bei jeder die Zeit. Der Rückblick zeigt dir, wie viele Stunden in welches Ziel geflossen sind.',
		download: 'Herunterladen',
		downloadFor: {
			mac: 'Für macOS herunterladen',
			windows: 'Für Windows herunterladen',
			linux: 'Für Linux herunterladen'
		},
		selfHost: 'Selbst hosten',
		note: 'Die App verbindet sich mit deinem eigenen libe-Server.',
		otherSystems: 'Andere Systeme',
		share: 'Link an mich schicken',
		copied: 'Link kopiert',
		phoneNote: 'libe richtest du am Computer ein. Danach läuft es auf deinem Handy im Browser.'
	},
	statement: {
		strong: 'libe ist für die Ziele eines einzelnen Menschen gemacht.',
		rest: 'Es gibt keine Teams und keine geteilten Boards. Du planst deine eigene Woche, und die Zahlen zählen deine eigenen Stunden.'
	},
	how: {
		label: 'So funktioniert es',
		steps: [
			{
				title: 'Such dir ein paar Quests aus',
				text: 'Eine Quest ist ein langfristiges Ziel wie "Einen Halbmarathon laufen". Sie hat eine Farbe, ein Emoji und auf Wunsch ein Zeitbudget pro Woche.'
			},
			{
				title: 'Plane deine Tage',
				text: 'Gib jeder Quest kleine nächste Schritte. Leg jede Aufgabe auf einen Wochentag oder lass sie im Backlog der Quest.'
			},
			{
				title: 'Konzentrier dich auf eine Aufgabe',
				text: 'Starte für eine Aufgabe einen Pomodoro, einen Countdown oder eine Stoppuhr. libe bucht jede Minute auf die Quest der Aufgabe.'
			},
			{
				title: 'Schau auf die Woche zurück',
				text: 'Der Rückblick zeigt die Stunden pro Quest neben ihrem Budget, für die Woche und für das Quartal.'
			}
		]
	},
	focus: {
		label: 'Fokus',
		title: 'Ein Timer auf allen Geräten.',
		text: 'Starte am Rechner einen Pomodoro und nimm das Handy mit in die Küche: Es zeigt dieselbe Zeit. Wenn die Phase endet, landen die Minuten bei der Quest der Aufgabe.',
		quest: 'Einen Halbmarathon laufen',
		questShort: 'Halbmarathon',
		task: 'Locker 5 km. Kopfhörer zu Hause lassen.',
		round: 'Runde 1 von 4',
		pause: 'Pausieren',
		complete: 'Abschließen',
		logged: '+25 min · Einen Halbmarathon laufen'
	},
	showcase: {
		plan: {
			label: 'Planen',
			title: 'Deine Woche in sieben Spalten.',
			text: 'Zieh Aufgaben von einem Tag auf einen anderen. Was noch keinen Tag hat, wartet im Backlog seiner Quest, und wiederkehrende Aufgaben stehen von selbst an ihren Tagen.'
		},
		review: {
			label: 'Rückblick',
			title: 'Sieh, wohin deine Stunden gegangen sind.',
			text: 'Der Rückblick vergleicht die Stunden jeder Quest mit ihrem Budget und mit der Woche oder dem Quartal davor.'
		}
	},
	features: {
		label: 'Funktionen',
		title: 'Was libe kann.',
		items: [
			{
				icon: 'house',
				title: 'Start',
				text: 'Die nächste Aufgabe, die Liste für heute und eine Zeitleiste des Tages.'
			},
			{
				icon: 'columns-3',
				title: 'Planen',
				text: 'Die Woche als Spalten zum Verschieben, ein Backlog pro Quest und wiederkehrende Aufgaben.'
			},
			{
				icon: 'timer',
				title: 'Fokus-Timer',
				text: 'Pomodoro, Countdown oder Stoppuhr. Ein Timer, den du auf einem Gerät startest, läuft auf allen.'
			},
			{
				icon: 'calendar',
				title: 'Kalender',
				text: 'Erfasste Zeit, geplante Zeitblöcke und deine abonnierten Kalender in einer Woche.'
			},
			{
				icon: 'chart-column',
				title: 'Rückblick',
				text: 'Stunden pro Quest für Woche und Quartal, verglichen mit dem Zeitraum davor.'
			},
			{
				icon: 'flame',
				title: 'Tagesziel und Serie',
				text: 'Ein Ring füllt sich, während du Zeit erfasst. Ruhetage unterbrechen deine Serie nicht.'
			},
			{
				icon: 'command',
				title: 'Befehlspalette',
				text: 'Mit Strg K oder Befehl K öffnest du jede Seite, Quest oder Aufgabe.'
			},
			{
				icon: 'bell',
				title: 'Benachrichtigungen',
				text: 'libe sagt dir, wenn eine Fokus-Phase endet, und zeigt die offenen Aufgaben von heute am App-Symbol.'
			}
		]
	},
	phone: {
		label: 'Handy',
		title: 'libe läuft auch auf deinem Handy.',
		text: 'Auf dem Handy zeigt libe weniger und öffnet Details, wenn du tippst. Leg libe auf deinen Home-Bildschirm, dann öffnet es sich im Vollbild, schickt Benachrichtigungen und hat eine Offline-Seite.',
		points: ['iPhone, iPad und Android', 'macOS, Windows und Linux', 'Deutsch und Englisch']
	},
	selfHost: {
		label: 'Selbst hosten',
		title: 'libe läuft auf deinem Server.',
		text: 'libe ist ein Server mit einer Postgres-Datenbank. Browser, Handy und Desktop-App verbinden sich mit ihm, und deine Daten bleiben in dieser Datenbank.',
		points: [
			{
				icon: 'user-round-x',
				title: 'Keine Konten',
				text: 'Ein neues Gerät koppelst du mit einem 6-stelligen Code von einem Gerät, das du schon nutzt.'
			},
			{
				icon: 'lock',
				title: 'Keine Analyse',
				text: 'libe sammelt keine Nutzungsdaten und hat keinen Cloud-Dienst im Hintergrund.'
			},
			{
				icon: 'server',
				title: 'Ein Docker-Image',
				text: 'Gebaut für amd64 und arm64. Compose startet es zusammen mit Postgres 17.'
			}
		],
		code: [
			'git clone https://github.com/antonsxh/libe.git && cd libe',
			'cp .env.example .env    # LIBE_SETUP_SECRET setzen',
			'docker compose up -d'
		],
		guide: 'Zur Anleitung fürs Selbst-Hosten'
	},
	cta: {
		title: 'Fang mit einer leeren Woche an.',
		text: 'libe ist kostenlos und läuft auf deinem eigenen Server.',
		download: 'libe herunterladen',
		github: 'Auf GitHub ansehen'
	},
	faq: {
		label: 'FAQ',
		title: 'Bevor du anfängst.',
		items: [
			{
				question: 'Gibt es eine gehostete Version?',
				answer:
					'Nein. libe läuft nur auf einem Server, den du selbst betreibst, und es gibt keinen Cloud-Dienst von libe. Es kostet nichts.'
			},
			{
				question: 'Was brauche ich dafür?',
				answer:
					'Einen Rechner mit Docker und Compose, amd64 oder arm64. Er kann bei dir zu Hause stehen oder ein kleiner gemieteter Server sein. Compose startet libe zusammen mit Postgres 17, und die Anleitung zum Selbsthosten erklärt HTTPS, Updates und Backups.',
				link: { to: 'guide', label: 'Anleitung zum Selbsthosten lesen' }
			},
			{
				question: 'Warum gibt es keine Konten?',
				answer:
					'Deine Geräte sind die Anmeldung. Das erste meldet sich mit dem Server-Passwort aus der .env an, und jedes weitere koppelst du mit einem 6-stelligen Code oder einem QR-Code von einem Gerät, das du schon nutzt. In den Einstellungen kannst du Geräte umbenennen oder entfernen.'
			},
			{
				question: 'Läuft es auf meinem Handy?',
				answer:
					'Ja, im Browser. Auf iPhone und iPad legst du libe in Safari auf den Home-Bildschirm: Dann öffnet es sich im Vollbild und schickt ab iOS 16.4 Benachrichtigungen. Dafür braucht dein Server HTTPS. Auf Android installierst du es über das Browsermenü.',
				link: { to: 'iphone', label: 'Home-Bildschirm-App einrichten' }
			},
			{
				question: 'Was passiert, wenn mein Server aus ist?',
				answer:
					'libe braucht seinen Server, denn dein Plan liegt in dessen Datenbank. Solange er nicht erreichbar ist, zeigen die Apps eine Offline-Seite.'
			},
			{
				question: 'Wie mache ich Backups?',
				answer:
					'Alles liegt in Postgres. Eine optionale Compose-Datei sichert die Datenbank vor jedem Start und einmal am Tag und behält die letzten 14 Backups. Kopier sie auch auf eine zweite Platte oder einen anderen Rechner.',
				link: { to: 'backups', label: 'Backups in der Anleitung' }
			},
			{
				question: 'Können zwei Menschen einen Server teilen?',
				answer:
					'libe ist für einen Menschen gemacht. Jedes gekoppelte Gerät sieht denselben Plan, also betreibt eine zweite Person ihren eigenen Server.'
			},
			{
				question: 'Brauche ich die Desktop-App?',
				answer:
					'Nein, der Browser reicht. Die Desktop-App ist ein Fenster um deinen Server, das dich über den Schlüsselbund des Systems angemeldet hält und sich selbst aktualisiert.'
			}
		]
	},
	notFound: {
		title: 'Seite nicht gefunden · libe',
		heading: 'Diese Seite gibt es nicht.',
		text: 'Vielleicht ist der Link alt, oder in der Adresse steckt ein Tippfehler.',
		home: 'Zur Startseite'
	},
	footer: {
		note: 'libe ist ein privates Projekt.',
		links: {
			source: 'GitHub',
			releases: 'Releases',
			guide: 'Selbst hosten',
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
			nightlyHint:
				'Nightly-Builds kommen aus main, höchstens alle 6 Stunden. Sie können Fehler haben.'
		},
		release: {
			loading: 'Neuestes Release wird geladen',
			failed: 'GitHub hat nicht geantwortet. Die Buttons öffnen die Releases-Seite.',
			unknown: 'Neuestes Release auf GitHub'
		},
		mac: {
			title: 'macOS',
			arm64: 'Apple Silicon (arm64)',
			intel: 'Mac mit Intel?',
			intelLink: 'Lade die x64-Version',
			note: 'Apple hat libe nicht notarisiert. Öffne es beim ersten Mal mit einem Rechtsklick und wähle Öffnen.'
		},
		windows: {
			title: 'Windows',
			x64: 'Windows 10, 11',
			note: 'Der Installer ist nicht signiert. Wenn SmartScreen warnt, klick auf Weitere Informationen und dann auf Trotzdem ausführen.'
		},
		linux: {
			title: 'Linux',
			deb: 'Debian, Ubuntu',
			appimage: 'x86_64',
			arm: 'ARM? Lade die arm64-Version als',
			or: 'oder'
		},
		phone: {
			title: 'Handy und Browser',
			ios: 'iPhone und iPad',
			iosDetail: 'In Safari auf Teilen, dann Zum Home-Bildschirm',
			android: 'Android und Desktop-Browser',
			androidDetail: 'Über das Browsermenü installieren',
			note: 'Hier gibt es nichts herunterzuladen. Öffne die Adresse deines Servers und füg libe von dort hinzu. iPhone und iPad brauchen HTTPS.'
		},
		docker: {
			title: 'Server',
			text: 'Du brauchst Docker mit Compose. Öffne danach http://localhost:3000 und gib das Server-Passwort aus der .env ein.',
			nightly: 'Nightly-Image verwenden',
			guide: 'Anleitung fürs Selbst-Hosten'
		},
		nixos: {
			title: 'NixOS',
			text: 'Die Desktop-App als Nix-Flake. Release-Builds kommen fertig gebaut aus libe.cachix.org.',
			docs: 'Anleitung für NixOS'
		},
		all: 'Alle Builds findest du auf der',
		allLink: 'Releases-Seite auf GitHub',
		noscript: 'Ohne JavaScript zeigt diese Seite das Release, mit dem sie gebaut wurde.'
	}
};
