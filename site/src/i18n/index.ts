import { en, type Messages } from './en.ts';
import { de } from './de.ts';

export type { Messages };
export const LOCALES = ['en', 'de'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

const BUNDLES: Record<Locale, Messages> = { en, de };

export const messages = (locale: Locale): Messages => BUNDLES[locale];
export const otherLocale = (locale: Locale): Locale => (locale === 'en' ? 'de' : 'en');

/** `/` and `/de/`, `/download/` and `/de/download/` (the default language has no prefix). */
export function path(locale: Locale, page: '' | 'download' = ''): string {
	return `${locale === DEFAULT_LOCALE ? '/' : `/${locale}/`}${page ? `${page}/` : ''}`;
}
