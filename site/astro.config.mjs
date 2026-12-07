import { defineConfig } from 'astro/config';

// Static output (`dist/`), no adapter and no backend: the download page asks GitHub from the
// browser. No `site` URL on purpose: the build doesn't know where the files will be served.
export default defineConfig({
	i18n: {
		locales: ['en', 'de'],
		defaultLocale: 'en',
		routing: { prefixDefaultLocale: false }
	},
	build: {
		format: 'directory',
		// A few KB of CSS per page: inline, so the first paint waits for no request.
		inlineStylesheets: 'always'
	},
	// The other page loads while the pointer rests on its link.
	prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
	// `astro preview` behind a Cloudflare quick tunnel.
	vite: { preview: { allowedHosts: ['.trycloudflare.com'] } }
});
