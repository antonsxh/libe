/**
 * schema.org data for search engines (JSON-LD in Base.astro): what libe is, where to get it and
 * the FAQ. URLs go through `absolute()` (src/lib/site.ts).
 */
import { path, type Locale, type Messages } from '../i18n/index.ts';
import { REPO_URL, type Release } from './releases.ts';
import { absolute } from './site.ts';

export function softwareApplication(locale: Locale, t: Messages, stable: Release | null) {
	return {
		'@context': 'https://schema.org',
		'@type': 'SoftwareApplication',
		name: 'libe',
		description: t.meta.homeDescription,
		url: absolute(path(locale)),
		downloadUrl: absolute(path(locale, 'download')),
		image: absolute(locale === 'en' ? '/og.jpg' : `/og-${locale}.jpg`),
		applicationCategory: 'ProductivityApplication',
		operatingSystem: 'macOS, Windows, Linux, iOS, iPadOS, Android',
		inLanguage: ['en', 'de'],
		...(stable && { softwareVersion: stable.version }),
		offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
		sameAs: [REPO_URL]
	};
}

export function faqPage(t: Messages) {
	return {
		'@context': 'https://schema.org',
		'@type': 'FAQPage',
		inLanguage: t.locale,
		mainEntity: t.faq.items.map((q) => ({
			'@type': 'Question',
			name: q.question,
			acceptedAnswer: { '@type': 'Answer', text: q.answer }
		}))
	};
}
