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
			'Ein Planer mit Fokus-Timer für deinen eigenen Server. Wähle ein paar Quests, plane kleine Aufgaben für die Woche und sieh am Ende, wo deine Zeit bleibt.',
		downloadTitle: 'libe herunterladen',
		downloadDescription:
			'Lade die Desktop-App von libe für macOS, Windows und Linux herunter, starte den Server mit Docker oder nutze libe auf dem Handy.'
	},
	nav: {
		skip: 'Zum Inhalt springen',
		home: 'libe Startseite',
		main: 'Hauptnavigation',
		menu: 'Menü',
		how: 'So funktioniert es',
		features: 'Funktionen',
		selfHost: 'Selbst hosten',
		faq: 'FAQ',
		github: 'GitHub',
		download: 'Download'
	},
	shots: {
		home: 'Startseite mit heutigem Datum, der nächsten Aufgabe samt Button "Fokus starten", den heutigen Aufgaben mit ihren Quests und Zeitblöcken am Abend',
		plan: 'Ansicht "Planen" mit einem Backlog pro Quest links und einer Spalte mit Aufgaben für jeden Wochentag',
		review:
			'Wochenrückblick mit Quest-Stunden neben dem Wochenziel, Tageswerten und den Stunden jeder Quest gegen ihr Budget',
		phoneHome: 'Startseite auf dem iPhone mit der nächsten Aufgabe und der unteren Tab-Leiste',
		phoneReview: 'Quartalsrückblick auf dem iPhone mit den wöchentlichen Stunden pro Quest',
		og: 'libe Titel "Mach in deiner Woche Platz für große Ziele." über einer Papierlandschaft mit vier Fahnen'
	},
	hero: {
		title: 'Mach in deiner Woche Platz für große Ziele.',
		lead: 'libe ist ein Planer mit Fokus-Timer für deinen eigenen Server. Du legst ein paar langfristige Quests an, planst kleine Aufgaben für die Woche und lässt beim Arbeiten den Timer laufen. Im Rückblick siehst du dann, wie viele Stunden wirklich in jedes Ziel geflossen sind.',
		download: 'Herunterladen',
		downloadFor: {
			mac: 'Für macOS laden',
			windows: 'Für Windows laden',
			linux: 'Für Linux laden'
		},
		selfHost: 'Selbst hosten',
		note: 'Die App verbindet sich mit deinem eigenen libe-Server.',
		otherSystems: 'Weitere Systeme',
		share: 'Link an mich schicken',
		copied: 'Link kopiert',
		phoneNote: 'Richte libe zuerst am Computer ein. Danach öffnest du es einfach im Handy-Browser.'
	},
	week: {
		view: 'Woche anzeigen',
		byDay: 'Nach Tagen',
		byQuest: 'Nach Quests',
		caption: 'Eine Beispielwoche, 19 Stunden',
		days: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'],
		quests: [
			'Meine Idee umsetzen',
			'Einen Halbmarathon laufen',
			'Jede Woche schreiben',
			'Weiterlernen'
		],
		tasks: [
			'Idee eingrenzen',
			'Kapitel lesen, Notizen',
			'Locker 5 km',
			'Ersten Ablauf skizzieren',
			'Text der Woche anfangen',
			'Startseite planen',
			'Intervalle laufen',
			'Einen Vortrag ansehen',
			'Drei Freunde nach Feedback fragen',
			'Ersten Prototyp bauen',
			'Langer Lauf, ruhiges Tempo',
			'Text überarbeiten'
		],
		hours: (h) => `${String(h).replace('.', ',')} h`,
		budget: (h) => `von ${h} h`,
		alt: 'Eine Beispielwoche als farbige Zeitblöcke. Nach Quests: Meine Idee umsetzen 11 von 10 Stunden, Einen Halbmarathon laufen 3,5 von 4, Jede Woche schreiben 3 von 3, Weiterlernen 1,5 von 2.'
	},
	statement: {
		strong: 'libe ist für eine Person gemacht.',
		rest: 'Es gibt keine Teams und keine geteilten Boards. Du planst deine eigene Woche und siehst, wo deine Zeit bleibt.'
	},
	how: {
		label: 'So funktioniert es',
		steps: [
			{
				title: 'Ein paar Quests anlegen',
				text: 'Eine Quest ist ein größeres Ziel, zum Beispiel "Einen Halbmarathon laufen". Gib ihr eine Farbe, ein Emoji und auf Wunsch ein Wochenbudget.'
			},
			{
				title: 'Nächste Schritte planen',
				text: 'Teile deine Quests in kleine Aufgaben auf. Plane sie für einen Tag dieser Woche ein oder lass sie erst mal im Backlog liegen.'
			},
			{
				title: 'An einer Aufgabe dranbleiben',
				text: 'Starte für eine Aufgabe einen Pomodoro, einen Countdown oder die Stoppuhr. Wenn du fertig bist, landen die Minuten direkt bei der Aufgabe und ihrer Quest.'
			},
			{
				title: 'Auf die Woche zurückschauen',
				text: 'Im Rückblick siehst du für jede Quest, wie deine Stunden im Vergleich zum Budget stehen, für diese Woche und das Quartal.'
			}
		]
	},
	focus: {
		title: 'Auf einem Gerät starten, auf dem anderen weitermachen.',
		text: 'Lass am Schreibtisch einen Pomodoro laufen und nimm das Handy mit in die Küche. Auf beiden siehst du denselben Timer, und wenn du fertig bist, landen die Minuten direkt bei der Aufgabe und ihrer Quest.',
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
			title: 'Sieben Tage nebeneinander.',
			text: 'Zieh Aufgaben einfach auf einen anderen Tag, hol dir neue aus dem Backlog jeder Quest und lass wiederkehrende Aufgaben von selbst erscheinen.'
		},
		review: {
			title: 'Wo deine Stunden bleiben.',
			text: 'Der Rückblick zeigt dir für jede Quest, wie nah du an deinem Budget bist, und vergleicht diese Woche oder das Quartal mit der Zeit davor.'
		}
	},
	features: {
		title: 'Was alles dabei ist.',
		items: [
			{
				icon: 'house',
				title: 'Start',
				text: 'Deine nächste Aufgabe, was heute ansteht und eine Zeitleiste für den Tag.'
			},
			{
				icon: 'columns-3',
				title: 'Planen',
				text: 'Sieben Tage als Spalten zum Verschieben, ein Backlog pro Quest und wiederkehrende Aufgaben.'
			},
			{
				icon: 'timer',
				title: 'Fokus-Timer',
				text: 'Pomodoro, Countdown oder Stoppuhr, live auf allen deinen gekoppelten Geräten.'
			},
			{
				icon: 'calendar',
				title: 'Kalender',
				text: 'Erfasste Zeiten, geplante Zeitblöcke und deine abonnierten Kalender in einer Woche.'
			},
			{
				icon: 'chart-column',
				title: 'Rückblick',
				text: 'Stunden pro Quest für Woche und Quartal, direkt verglichen mit der Zeit davor.'
			},
			{
				icon: 'flame',
				title: 'Tagesziel und Serie',
				text: 'Ein Ring füllt sich mit deiner erfassten Zeit, und an Ruhetagen reißt deine Serie nicht ab.'
			},
			{
				icon: 'command',
				title: 'Befehlspalette',
				text: 'Mit Strg K oder Befehl K springst du direkt zu jeder Seite, Quest oder Aufgabe.'
			},
			{
				icon: 'bell',
				title: 'Benachrichtigungen',
				text: 'Sagt dir Bescheid, wenn eine Fokusphase vorbei ist, und zeigt die offenen Aufgaben von heute am App-Symbol.'
			}
		]
	},
	phone: {
		title: 'Auch fürs Handy gemacht.',
		text: 'Auf dem Handy zeigt libe weniger auf einmal und öffnet Details, wenn du darauf tippst. Auf dem Home-Bildschirm läuft es im Vollbild, schickt Benachrichtigungen und zeigt eine Offline-Seite, falls der Server mal aus ist.',
		points: ['iPhone, iPad und Android', 'macOS, Windows und Linux', 'Deutsch und Englisch']
	},
	selfHost: {
		title: 'Dein Server, deine Datenbank.',
		text: 'libe läuft als Server mit Postgres im Hintergrund. Browser, Handy und Desktop-App verbinden sich dorthin, und deine Daten bleiben in deiner Datenbank.',
		points: [
			{
				icon: 'user-round-x',
				title: 'Keine Konten',
				text: 'Neue Geräte koppelst du einfach per 6-stelligem Code von einem Gerät, das du schon nutzt.'
			},
			{
				icon: 'lock',
				title: 'Kein Tracking',
				text: 'libe sammelt keine Nutzungsdaten und kommt komplett ohne Cloud-Dienst aus.'
			},
			{
				icon: 'server',
				title: 'Ein Docker-Image',
				text: 'Läuft auf amd64 und arm64, und Compose startet es direkt zusammen mit Postgres 17.'
			}
		],
		code: [
			'git clone https://github.com/antonsxh/libe.git && cd libe',
			'cp .env.example .env    # LIBE_SETUP_SECRET setzen',
			'docker compose up -d'
		],
		guide: 'Anleitung zum Selbsthosten lesen'
	},
	cta: {
		title: 'Starte mit einer frischen Woche.',
		text: 'libe kostet nichts und läuft auf deinem eigenen Server.',
		download: 'libe herunterladen',
		github: 'Auf GitHub ansehen'
	},
	faq: {
		title: 'Häufige Fragen.',
		items: [
			{
				question: 'Gibt es eine gehostete Version?',
				answer:
					'Nein, eine libe-Cloud oder bezahlte Tarife gibt es nicht. Du betreibst den Server selbst.'
			},
			{
				question: 'Was brauche ich dafür?',
				answer:
					'Einen amd64- oder arm64-Rechner mit Docker und Compose, egal ob zu Hause oder auf einem kleinen VPS. Compose startet libe zusammen mit Postgres 17. Wie HTTPS, Updates und Backups laufen, steht in der Anleitung.',
				link: { to: 'guide', label: 'Anleitung zum Selbsthosten lesen' }
			},
			{
				question: 'Warum gibt es keine Konten?',
				answer:
					'Deine Geräte sind die Anmeldung. Das erste meldest du mit dem Server-Passwort aus der .env an, jedes weitere koppelst du per 6-stelligem Code oder QR-Code von einem Gerät, das schon dabei ist. In den Einstellungen kannst du Geräte jederzeit umbenennen oder entfernen.'
			},
			{
				question: 'Funktioniert libe auf dem Handy?',
				answer:
					'Ja, direkt im Browser. Auf dem iPhone oder iPad öffnest du deinen Server in Safari und tippst auf "Zum Home-Bildschirm". Dann läuft libe im Vollbild und schickt ab iOS 16.4 auch Benachrichtigungen, solange dein Server über HTTPS läuft. Auf Android installierst du es einfach über das Browsermenü.',
				link: { to: 'iphone', label: 'Home-Bildschirm-App einrichten' }
			},
			{
				question: 'Was passiert, wenn mein Server aus ist?',
				answer:
					'Dein Plan und deine Zeiten liegen in der Datenbank auf deinem Server. Ohne Verbindung kann libe sie nicht laden und zeigt stattdessen eine Offline-Seite.'
			},
			{
				question: 'Wie sichere ich meine Daten?',
				answer:
					'Alles liegt in Postgres. Eine optionale Compose-Datei sichert die Datenbank vor jedem Start und einmal am Tag und behält die letzten 14 Backups. Vergiss nur nicht, sie zusätzlich auf ein anderes Laufwerk oder einen anderen Rechner zu kopieren.',
				link: { to: 'backups', label: 'Backups in der Anleitung' }
			},
			{
				question: 'Können mehrere Leute denselben Server nutzen?',
				answer:
					'Nein, libe ist für eine einzelne Person gedacht. Alle gekoppelten Geräte sehen denselben Plan und dieselben Zeiten, also braucht jeder einen eigenen Server.'
			},
			{
				question: 'Brauche ich die Desktop-App?',
				answer:
					'Nein, der Browser reicht völlig. Die Desktop-App gibt deinem Server einfach ein eigenes Fenster, hält dich über den Schlüsselbund deines Systems angemeldet und aktualisiert sich selbst.'
			}
		]
	},
	notFound: {
		title: 'Seite nicht gefunden · libe',
		heading: 'Hier ist nichts.',
		text: 'Vielleicht ist der Link veraltet oder in der Adresse steckt ein Tippfehler.',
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
			nightlyHint: 'Kommt höchstens alle 6 Stunden frisch aus main. Kann noch Fehler haben.'
		},
		release: {
			loading: 'Neuestes Release wird geladen',
			failed:
				'GitHub war gerade nicht erreichbar. Die Buttons führen dich direkt zur Releases-Seite.',
			unknown: 'Neuestes Release auf GitHub'
		},
		mac: {
			title: 'macOS',
			arm64: 'Apple Silicon (arm64)',
			intel: 'Mac mit Intel-Chip?',
			intelLink: 'Hier gibt es den x64-Build',
			note: 'libe ist nicht von Apple notarisiert. Klick beim ersten Start mit der rechten Maustaste auf die App und wähle "Öffnen".'
		},
		windows: {
			title: 'Windows',
			x64: 'Windows 10, 11',
			note: 'Der Installer ist nicht signiert. Falls SmartScreen sich meldet, klick auf "Weitere Informationen" und dann auf "Trotzdem ausführen".'
		},
		linux: {
			title: 'Linux',
			deb: 'Debian, Ubuntu',
			appimage: 'x86_64',
			arm: 'Auf einem ARM-Rechner? Lade arm64 als',
			or: 'oder'
		},
		phone: {
			title: 'Handy und Browser',
			ios: 'iPhone und iPad',
			iosDetail: 'In Safari auf "Teilen" tippen, dann "Zum Home-Bildschirm"',
			android: 'Android und Desktop-Browser',
			androidDetail: 'Einfach über das Browsermenü installieren',
			note: 'Du musst nichts herunterladen. Öffne einfach die Adresse deines Servers im Browser und füge libe dort hinzu. Auf iPhone und iPad braucht dein Server dafür HTTPS.'
		},
		docker: {
			title: 'Server',
			text: 'Du brauchst Docker mit Compose. Sobald der Server läuft, öffnest du http://localhost:3000 und meldest dich mit dem Server-Passwort aus der .env an.',
			nightly: 'Nightly-Image nutzen',
			guide: 'Anleitung zum Selbsthosten'
		},
		nixos: {
			title: 'NixOS',
			text: 'Die Desktop-App gibt es auch als Nix-Flake, mit fertigen Release-Builds auf libe.cachix.org.',
			docs: 'NixOS-Anleitung'
		},
		all: 'Alle Builds findest du auf der',
		allLink: 'GitHub-Releases-Seite',
		noscript:
			'Ohne JavaScript zeigt diese Seite das Release, das beim Bauen der Website aktuell war.'
	}
};
