import { describe, expect, test } from 'bun:test';
import { siteOrigin } from './site.ts';

describe('siteOrigin', () => {
	test('is empty without SITE_URL', () => {
		expect(siteOrigin(undefined)).toBe('');
		expect(siteOrigin('  ')).toBe('');
	});

	test('keeps only scheme, host and port', () => {
		expect(siteOrigin('https://libe.example.com/')).toBe('https://libe.example.com');
		expect(siteOrigin(' http://192.168.1.5:8080/x ')).toBe('http://192.168.1.5:8080');
	});

	test('refuses anything but http(s)', () => {
		expect(() => siteOrigin('ftp://libe.example.com')).toThrow('SITE_URL');
		expect(() => siteOrigin('libe.example.com')).toThrow();
	});
});
