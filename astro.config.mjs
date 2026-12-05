import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { siteAssets } from './src/integrations/site-assets.ts';

export default defineConfig({
  site: 'https://design.jskyzero.com',
  trailingSlash: 'ignore',
  build: {
    format: 'directory',
  },
  integrations: [
    sitemap(),
    siteAssets(),
  ],
  vite: {
    css: {
      preprocessorOptions: {
        scss: {
          api: 'modern-compiler',
        },
      },
    },
  },
});
