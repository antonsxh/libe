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
		homeTitle: 'libe · Selbst gehosteter Planer und Fokus-Timer',
		homeDescription:
			'Betreib libe auf deinem eigenen Server. Leg ein paar langfristige Quests fest, verteil kleine Aufgaben auf deine Woche, miss die Fokuszeit und sieh, wohin deine Stunden fließen.',
		downloadTitle: 'libe herunterladen',
		downloadDescription:
			'Hol dir die libe Desktop-App für macOS, Windows und Linux, starte den Server per Docker oder leg libe auf dein Handy.'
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
		home: 'Startseite mit heutigem Datum, nächster Aufgabe samt Fokus-Start-Button, heutigen Aufgaben mit Quests und Zeitblöcken am Abend',
		plan: 'Plan-Ansicht mit Backlog pro Quest links und einer Aufgabenspalte für jeden Wochentag',
		review:
			'Wochenrückblick mit Quest-Stunden gegen das Wochenziel, Tageswerten und Stunden pro Quest gegen das Budget',
		phoneHome: 'Startseite auf dem iPhone mit nächster Aufgabe und unterer Tab-Leiste',
		phoneReview: 'Quartalsrückblick auf dem iPhone mit wöchentlichen Stunden pro Quest',
		og: 'libe Titel "Bau deine Woche um ein paar echte Ziele auf." über einer Papierlandschaft mit vier Fahnen'
	},
	hero: {
		title: 'Bau deine Woche um ein paar echte Ziele auf.',
		lead: 'libe ist ein Planer und Fokus-Timer, den du selbst hostest. Such dir ein paar langfristige Quests aus, leg kleine Aufgaben auf deine Woche und stopp die Zeit. Im Rückblick siehst du, wie viele Stunden du wirklich in jedes Ziel gesteckt hast.',
		download: 'Herunterladen',
		downloadFor: {
			mac: 'Für macOS laden',
			windows: 'Für Windows laden',
			linux: 'Für Linux laden'
		},
		selfHost: 'Selbst hosten',
		note: 'Verbindet sich mit deinem eigenen libe-Server.',
		otherSystems: 'Weitere Systeme',
		share: 'Link an mich senden',
		copied: 'Link kopiert',
		phoneNote: 'Richte libe zuerst auf einem Computer ein und öffne es danach im Handy-Browser.'
	},
	week: {
		view: 'Woche anzeigen',
		byDay: 'Nach Tagen',
		byQuest: 'Nach Quests',
		caption: 'Eine Beispielwoche, 19 Stunden',
		days: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'],
		quests: [
			'Meine Idee starten',
			'Einen Halbmarathon laufen',
			'Jede Woche schreiben',
			'Weiterlernen'
		],
		tasks: [
			'Ideen sortieren, die sich lohnen',
			'Ein Kapitel lesen, Notizen',
			'Locker 5 km',
			'Onboarding skizzieren',
			'Essay der Woche entwerfen',
			'Landingpage gliedern',
			'Intervalle laufen',
			'Einen Vortrag ansehen',
			'Drei Freunde um Feedback bitten',
			'Ersten Prototyp bauen',
			'Langer Lauf, ruhiges Tempo',
			'Essay überarbeiten'
		],
		hours: (h) => `${String(h).replace('.', ',')} h`,
		budget: (h) => `von ${h} h`,
		alt: 'Eine Beispielwoche als farbige Zeitblöcke. Nach Quests: Meine Idee starten 11 von 10 Stunden, Einen Halbmarathon laufen 3,5 von 4, Jede Woche schreiben 3 von 3, Weiterlernen 1,5 von 2.'
	},
	statement: {
		strong: 'libe ist für eine einzelne Person gemacht.',
		rest: 'Keine Teams, keine geteilten Boards, keine Statusrunden. Nur deine Woche und deine Stunden.'
	},
	how: {
		label: 'So funktioniert es',
		steps: [
			{
				title: 'Ein paar Quests wählen',
				text: 'Eine Quest ist ein längerfristiges Ziel wie "Einen Halbmarathon laufen". Du gibst ihr Farbe, Emoji und auf Wunsch ein Stundenbudget pro Woche.'
			},
			{
				title: 'Nächste Schritte anlegen',
				text: 'Zerleg Quests in kleine Aufgaben. Plane sie auf einen bestimmten Tag der Woche oder park sie im Backlog der Quest.'
			},
			{
				title: 'Eine Aufgabe fokussiert angehen',
				text: 'Starte Pomodoro, Countdown oder Stoppuhr für eine Aufgabe. Nach Abschluss zählen die Minuten für diese Aufgabe und ihre Quest.'
			},
			{
				title: 'Im Rückblick nachsehen',
				text: 'Vergleich die Stunden pro Quest direkt mit deinem Budget für die aktuelle Woche und das Quartal.'
			}
		]
	},
	focus: {
		title: 'Auf einem Gerät starten, auf dem nächsten weitersehen.',
		text: 'Starte am Schreibtisch einen Pomodoro und nimm das Handy mit in die Küche. Beide zeigen den laufenden Timer, und am Ende landen die Minuten bei der Quest der Aufgabe.',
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
			text: 'Verschieb Aufgaben per Drag-and-Drop zwischen Tagen, zieh Einträge aus dem Quest-Backlog und lass wiederkehrende Aufgaben an ihren Tagen auftauchen.'
		},
		review: {
			title: 'Sehen, wohin deine Zeit geht.',
			text: 'Stell die Stunden jeder Quest ihrem Budget gegenüber und vergleich die laufende Woche oder das Quartal mit dem Zeitraum davor.'
		}
	},
	features: {
		title: 'Was drin steckt.',
		items: [
			{
				icon: 'house',
				title: 'Start',
				text: 'Deine nächste Aufgabe, offene Punkte für heute und eine Tages-Zeitleiste.'
			},
			{
				icon: 'columns-3',
				title: 'Planen',
				text: 'Sieben Tagesspalten mit Drag-and-Drop, Backlogs pro Quest und Serienaufgaben.'
			},
			{
				icon: 'timer',
				title: 'Fokus-Timer',
				text: 'Pomodoro, Countdown und Stoppuhr, synchron über deine gekoppelten Geräte.'
			},
			{
				icon: 'calendar',
				title: 'Kalender',
				text: 'Erfasste Zeiten, geplante Zeitblöcke und abonnierte Kalender in einer Wochenansicht.'
			},
			{
				icon: 'chart-column',
				title: 'Rückblick',
				text: 'Wochen- und Quartalsstunden pro Quest im Vergleich zum vorherigen Zeitraum.'
			},
			{
				icon: 'flame',
				title: 'Tagesziel und Serie',
				text: 'Ein Ring füllt sich mit deiner Fokuszeit, während Ruhetage die Serie halten.'
			},
			{
				icon: 'command',
				title: 'Befehlspalette',
				text: 'Mit Strg K oder Befehl K springst du direkt zu Seiten, Quests oder Aufgaben.'
			},
			{
				icon: 'bell',
				title: 'Benachrichtigungen',
				text: 'Meldet das Ende einer Fokusphase und zeigt offene Tagesaufgaben am App-Symbol.'
			}
		]
	},
	phone: {
		title: 'Auch unterwegs dabei.',
		text: 'Auf dem Handy bleibt die Ansicht schlank und zeigt Details erst beim Tippen. Leg libe auf den Home-Bildschirm für Vollbild, Benachrichtigungen und eine Offline-Seite.',
		points: ['iPhone, iPad und Android', 'macOS, Windows und Linux', 'Deutsch und Englisch']
	},
	selfHost: {
		title: 'Dein Server, deine Datenbank.',
		text: 'libe läuft als Server mit Postgres im Hintergrund. Browser, Handy und Desktop-App verbinden sich dorthin, und deine Daten bleiben in deiner Datenbank.',
		points: [
			{
				icon: 'user-round-x',
				title: 'Keine Konten',
				text: 'Kopple weitere Geräte mit einem 6-stelligen Code von einem bereits gekoppelten Gerät.'
			},
			{
				icon: 'lock',
				title: 'Kein Tracking',
				text: 'Keine Analyse-Skripte, keine Telemetrie und kein externer Cloud-Dienst.'
			},
			{
				icon: 'server',
				title: 'Ein Docker-Image',
				text: 'Für amd64 und arm64 gebaut und per Compose zusammen mit Postgres 17 startbar.'
			}
		],
		code: [
			'git clone https://github.com/antonsxh/libe.git && cd libe',
			'cp .env.example .env    # LIBE_SETUP_SECRET setzen',
			'docker compose up -d'
		],
		guide: 'Anleitung zum Selbst-Hosten lesen'
	},
	cta: {
		title: 'Mit einer freien Woche starten.',
		text: 'Kostenlos nutzbar und auf eigener Hardware oder einem eigenen Server zu Hause.',
		download: 'libe herunterladen',
		github: 'Auf GitHub ansehen'
	},
	faq: {
		title: 'Häufige Fragen.',
		items: [
			{
				question: 'Gibt es eine gehostete Version?',
				answer:
					'Nein. Es gibt weder eine gehostete libe-Cloud noch kostenpflichtige Tarife. Du betreibst den Server selbst.'
			},
			{
				question: 'Was brauche ich zum Betreiben?',
				answer:
					'Einen amd64- oder arm64-Rechner mit Docker und Compose, egal ob zu Hause oder auf einem kleinen VPS. Compose startet libe zusammen mit Postgres 17. Details zu HTTPS, Updates und Backups stehen in der Anleitung.',
				link: { to: 'guide', label: 'Anleitung zum Selbst-Hosten lesen' }
			},
			{
				question: 'Warum gibt es keine Konten?',
				answer:
					'Der Zugriff läuft über gekoppelte Geräte. Das erste Gerät meldet sich mit dem Secret aus der .env an, weitere Geräte koppelst du per 6-stelligem Code oder QR-Code von einem bestehenden Gerät. In den Einstellungen kannst du Geräte umbenennen oder entfernen.'
			},
			{
				question: 'Funktioniert libe auf dem Handy?',
				answer:
					'Ja, im Browser. Auf iPhone oder iPad öffnest du die Server-Adresse in Safari und tippst auf Zum Home-Bildschirm, um libe im Vollbild zu nutzen und ab iOS 16.4 Benachrichtigungen zu erhalten. Dafür ist HTTPS nötig. Auf Android installierst du die App über das Browsermenü.',
				link: { to: 'iphone', label: 'Home-Bildschirm-App einrichten' }
			},
			{
				question: 'Was passiert, wenn der Server aus ist?',
				answer:
					'Da dein Plan und deine Zeiten in der Datenbank des Servers liegen, kann libe ohne Verbindung nicht synchronisieren und zeigt stattdessen eine Offline-Seite.'
			},
			{
				question: 'Wie sichere ich meine Daten?',
				answer:
					'Alles steckt in Postgres. Ein optionales Compose-Setup erstellt Sicherungen vor dem Start und einmal täglich und behält die letzten 14 Stände. Kopier die Backups zusätzlich auf ein anderes Laufwerk oder einen anderen Rechner.',
				link: { to: 'backups', label: 'Backups in der Anleitung' }
			},
			{
				question: 'Können mehrere Personen denselben Server nutzen?',
				answer:
					'Nein, libe ist für eine Person gedacht. Alle gekoppelten Geräte teilen sich denselben Stand, daher sollte jede weitere Person einen eigenen Server betreiben.'
			},
			{
				question: 'Brauche ich die Desktop-App?',
				answer:
					'Nein, der Browser reicht. Die Desktop-App verpackt deinen Server in einem eigenen Fenster, speichert den Login im System-Schlüsselbund und kümmert sich um Updates.'
			}
		]
	},
	notFound: {
		title: 'Seite nicht gefunden · libe',
		heading: 'Hier gibt es nichts.',
		text: 'Prüf die Adresse auf Tippfehler oder geh zurück auf die Startseite.',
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
			nightlyHint: 'Baut höchstens alle 6 Stunden aus main. Kann Fehler enthalten.'
		},
		release: {
			loading: 'Neuestes Release wird geladen',
			failed: 'GitHub war nicht erreichbar. Öffne über die Buttons die Releases-Seite.',
			unknown: 'Neuestes Release auf GitHub'
		},
		mac: {
			title: 'macOS',
			arm64: 'Apple Silicon (arm64)',
			intel: 'Intel-Mac im Einsatz?',
			intelLink: 'x64-Build herunterladen',
			note: 'libe ist nicht von Apple notarisiert. Mach beim ersten Start einen Rechtsklick und wähle Öffnen.'
		},
		windows: {
			title: 'Windows',
			x64: 'Windows 10, 11',
			note: 'Der Installer ist nicht signiert. Falls SmartScreen warnt, klick auf Weitere Informationen und dann auf Trotzdem ausführen.'
		},
		linux: {
			title: 'Linux',
			deb: 'Debian, Ubuntu',
			appimage: 'x86_64',
			arm: 'ARM nötig? Lade den arm64-Build als',
			or: 'oder'
		},
		phone: {
			title: 'Handy und Browser',
			ios: 'iPhone und iPad',
			iosDetail: 'In Safari auf Teilen tippen und Zum Home-Bildschirm wählen',
			android: 'Android und Desktop-Browser',
			androidDetail: 'Über das Menü des Browsers installieren',
			note: 'Kein Download nötig. Öffne die Adresse deines Servers im Browser und füg libe dort hinzu. iPhone und iPad setzen HTTPS voraus.'
		},
		docker: {
			title: 'Server',
			text: 'Setzt Docker mit Compose voraus. Öffne danach http://localhost:3000 und melde dich mit dem Secret aus der .env an.',
			nightly: 'Nightly-Image nutzen',
			guide: 'Anleitung zum Selbst-Hosten'
		},
		nixos: {
			title: 'NixOS',
			text: 'Als Nix-Flake für die Desktop-App verfügbar, mit vorkompilierten Release-Paketen über libe.cachix.org.',
			docs: 'NixOS-Anleitung'
		},
		all: 'Alle Builds liegen auf der',
		allLink: 'GitHub-Releases-Seite',
		noscript: 'Ohne JavaScript zeigt diese Seite das Release vom Zeitpunkt des Builds.'
	}
};
