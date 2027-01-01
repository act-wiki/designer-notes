import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { siteAssets } from './src/integrations/site-assets.ts';
import { collectExcludedSitemapPaths } from './src/lib/post-meta.ts';

const excludedSitemapPaths = collectExcludedSitemapPaths();

function decodePathname(pathname) {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

export default defineConfig({
  site: 'https://design.jskyzero.com',
  trailingSlash: 'ignore',
  build: {
    format: 'directory',
  },
  integrations: [
    sitemap({
      filter: (page) => {
        const rawPathname = new URL(page).pathname;
        const pathname = decodePathname(rawPathname).replace(/\/+$/, '') || '/';
        return !excludedSitemapPaths.has(pathname);
      },
    }),
    siteAssets(),
  ],
});
