// https://llmstxt.org: a short index of what libe is and where its official pages are.
import type { APIRoute } from 'astro';
import { en } from '../i18n/en.ts';
import { path } from '../i18n/index.ts';
import { RELEASES_URL, REPO_URL } from '../lib/releases.ts';
import { absolute } from '../lib/site.ts';

const docs = `${REPO_URL}/blob/main/docs`;

export const GET: APIRoute = () =>
	new Response(
		`# libe

> ${en.meta.homeDescription}

libe is self-hosted: one server (Docker image ghcr.io/antonsxh/libe, with Postgres 17) that the browser, the phone's Home Screen app and the desktop app connect to. There are no accounts, no analytics and no hosted version. It is for one person and comes in English and German.

## Pages

- [Home](${absolute(path('en'))}): what libe does
- [Download](${absolute(path('en', 'download'))}): desktop apps for macOS, Windows and Linux, the server, NixOS
- [German home page](${absolute(path('de'))})

## Docs

- [Source code](${REPO_URL})
- [Releases](${RELEASES_URL}): desktop installers and changelogs
- [Self-hosting guide](${docs}/SELF_HOSTING.md): Docker, configuration, pairing, HTTPS, backups
- [Desktop app](${docs}/TAURI.md)
- [NixOS](${docs}/NIXOS.md)

## FAQ

${en.faq.items.map((q) => `- ${q.question} ${q.answer}`).join('\n')}
`,
		{ headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
	);
