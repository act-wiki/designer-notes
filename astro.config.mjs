import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { siteAssets } from './src/integrations/site-assets.ts';

const POST_FILENAME_RE = /^(\d{4})-(\d{2})-(\d{2})-(.+)\.md$/;

function hasNoindexDirective(data) {
  return typeof data.robots === 'string' && /\bnoindex\b/i.test(data.robots);
}

function normalizeExcludedPath(routePath) {
  return ('/' + routePath.replace(/^\/+|\/+$/g, '')).replace(/\/+$/, '');
}

function collectExcludedSitemapPaths(rootDir = process.cwd()) {
  const excluded = new Set(['/github', '/program', '/404', '/404.html']);

  const pagesDir = path.join(rootDir, 'src', 'data', 'pages');
  if (fs.existsSync(pagesDir)) {
    for (const entry of fs.readdirSync(pagesDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      const raw = fs.readFileSync(path.join(pagesDir, entry.name), 'utf8');
      const parsed = /^---\r?\n/.test(raw) ? matter(raw) : { data: {} };
      const data = parsed.data || {};
      if (hasNoindexDirective(data) && typeof data.permalink === 'string' && data.permalink.trim()) {
        excluded.add(normalizeExcludedPath(data.permalink.trim()));
      }
    }
  }

  const postsDir = path.join(rootDir, '_posts');
  if (!fs.existsSync(postsDir)) return excluded;

  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(rootDir, full).split(path.sep).join('/');
      if (rel.startsWith('_posts/TODO/')) continue;
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        const raw = fs.readFileSync(full, 'utf8');
        if (
          !raw.includes('redirect_to') &&
          !raw.includes('window.location.replace') &&
          !raw.includes('robots:')
        ) {
          continue;
        }
        const parsed = /^---\r?\n/.test(raw) ? matter(raw) : { data: {}, content: raw };
        const data = parsed.data || {};
        if (data.layout === 'home' || data.draft === true || data.published === false) continue;
        const hasRedirect =
          (typeof data.redirect_to === 'string' && data.redirect_to.trim()) ||
          /window\.location\.replace\(\s*['"]([^'"]+)['"]\s*\)/.test(parsed.content);
        if (!hasRedirect && !hasNoindexDirective(data)) continue;

        let routePath = '';
        if (typeof data.permalink === 'string' && data.permalink.trim()) {
          routePath = data.permalink.trim();
        } else {
          const m = entry.name.match(POST_FILENAME_RE);
          let y = m ? m[1] : '';
          let mo = m ? m[2] : '';
          let d = m ? m[3] : '';
          const slug = m ? m[4] : path.basename(entry.name, '.md');
          if (data.date instanceof Date && !Number.isNaN(data.date.getTime())) {
            y = String(data.date.getUTCFullYear());
            mo = String(data.date.getUTCMonth() + 1).padStart(2, '0');
            d = String(data.date.getUTCDate()).padStart(2, '0');
          } else if (typeof data.date === 'string') {
            const dm = data.date.match(/^(\d{4})-(\d{2})-(\d{2})/);
            if (dm) [, y, mo, d] = dm;
          }
          if (y && mo && d && slug) {
            routePath = `/${y}/${mo}/${d}/${slug}/`;
          }
        }
        if (routePath) {
          excluded.add(normalizeExcludedPath(routePath));
        }
      }
    }
  };

  walk(postsDir);
  return excluded;
}

const excludedSitemapPaths = collectExcludedSitemapPaths();

export default defineConfig({
  site: 'https://design.jskyzero.com',
  trailingSlash: 'ignore',
  build: {
    format: 'directory',
  },
  integrations: [
    sitemap({
      filter: (page) => {
        const pathname = new URL(page).pathname.replace(/\/+$/, '') || '/';
        return !excludedSitemapPaths.has(pathname);
      },
    }),
    siteAssets(),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
