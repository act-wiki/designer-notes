// Run with: npm run verify:dist
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const distDir = path.join(process.cwd(), 'dist');
assert.ok(fs.existsSync(distDir), 'dist/ directory must exist (run npm run build first)');

function walkFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// 1. 必需产物存在
for (const reqFile of [
  'index.html',
  'robots.txt',
  'sitemap-index.xml',
  'sitemap-0.xml',
  'feed.xml',
  'search.json',
  '404.html',
  'CNAME',
]) {
  assert.ok(fs.existsSync(path.join(distDir, reqFile)), `Missing required dist file: ${reqFile}`);
}

const htmlFiles = walkFiles(distDir).filter((f) => f.endsWith('.html'));
assert.ok(htmlFiles.length > 0, 'Expected built HTML files in dist/');

// 2. 全站资产完整性、站内链接完整性、混合内容、重复 ID、JSON-LD 与页内锚点检查
const missingAssets: string[] = [];
const brokenInternalLinks: string[] = [];
const mixedContentImgs: string[] = [];
const duplicateIds: string[] = [];
const invalidJsonLd: string[] = [];
const brokenAnchors: string[] = [];

for (const file of htmlFiles) {
  const rel = path.relative(distDir, file).split(path.sep).join('/');
  const fullHtml = fs.readFileSync(file, 'utf8');
  const html = fullHtml.replace(/<!--[\s\S]*?-->/g, '');

  // Duplicate IDs
  const idCounts = new Map<string, number>();
  for (const m of html.matchAll(/\bid="([^"]+)"/g)) {
    idCounts.set(m[1], (idCounts.get(m[1]) || 0) + 1);
  }
  const dups = [...idCounts.entries()].filter(([, c]) => c > 1);
  if (dups.length > 0) {
    duplicateIds.push(`${rel}: ${dups.map(([id, c]) => `${id}×${c}`).join(', ')}`);
  }

  // JSON-LD validity
  for (const m of fullHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      JSON.parse(m[1]);
    } catch (err) {
      invalidJsonLd.push(`${rel}: ${(err as Error).message}`);
    }
  }

  // In-page #anchor links
  for (const m of html.matchAll(/href="#([^"]+)"/g)) {
    const target = safeDecode(m[1]);
    if (!idCounts.has(target)) {
      brokenAnchors.push(`${rel} -> #${m[1]}`);
    }
  }

  // Local /assets/ refs
  for (const m of html.matchAll(/(?:src|href|poster|content)="(?:https:\/\/design\.jskyzero\.com)?(\/assets\/[^"?#]+)/gi)) {
    const assetPath = safeDecode(m[1]).slice(1);
    if (!fs.existsSync(path.join(distDir, assetPath))) {
      missingAssets.push(`${rel} -> ${m[1]}`);
    }
  }
  for (const m of html.matchAll(/srcset="([^"]+)"/gi)) {
    for (const part of m[1].split(',')) {
      const url = part.trim().split(/\s+/)[0];
      if (url?.startsWith('/assets/')) {
        const assetPath = safeDecode(url).slice(1);
        if (!fs.existsSync(path.join(distDir, assetPath))) {
          missingAssets.push(`${rel} -> srcset:${url}`);
        }
      }
    }
  }

  // Internal links
  for (const m of html.matchAll(/href="(\/(?!\/|assets\/|_astro\/)[^"#?]*)/g)) {
    const p = safeDecode(m[1]);
    const candidates = [
      path.join(distDir, p.slice(1)),
      path.join(distDir, p.slice(1), 'index.html'),
      path.join(distDir, p.slice(1) + '.html'),
    ];
    if (!candidates.some((c) => fs.existsSync(c) && fs.statSync(c).isFile())) {
      brokenInternalLinks.push(`${rel} -> ${m[1]}`);
    }
  }
  for (const m of html.matchAll(/href="https?:\/\/design\.jskyzero\.com(\/[^"#?]*)/g)) {
    const p = safeDecode(m[1]);
    const candidates = [
      path.join(distDir, p.slice(1)),
      path.join(distDir, p.slice(1), 'index.html'),
    ];
    if (!candidates.some((c) => fs.existsSync(c) && fs.statSync(c).isFile())) {
      brokenInternalLinks.push(`${rel} -> https://design.jskyzero.com${m[1]}`);
    }
  }

  // Mixed-content HTTP images
  for (const m of html.matchAll(/<img[^>]+src="(http:\/\/[^"]+)"/gi)) {
    mixedContentImgs.push(`${rel} -> ${m[1]}`);
  }
}

assert.deepEqual(missingAssets, [], `Missing assets in dist:\n${missingAssets.join('\n')}`);
assert.deepEqual(brokenInternalLinks, [], `Broken internal links:\n${brokenInternalLinks.join('\n')}`);
assert.deepEqual(mixedContentImgs, [], `HTTP mixed-content images:\n${mixedContentImgs.join('\n')}`);
assert.deepEqual(duplicateIds, [], `Duplicate HTML IDs:\n${duplicateIds.join('\n')}`);
assert.deepEqual(invalidJsonLd, [], `Invalid JSON-LD:\n${invalidJsonLd.join('\n')}`);
assert.deepEqual(brokenAnchors, [], `Broken in-page anchors:\n${brokenAnchors.join('\n')}`);

// 3. Sitemap 排除规则
const sitemapXml = fs.readFileSync(path.join(distDir, 'sitemap-0.xml'), 'utf8');
for (const forbidden of [
  '/github/',
  '/program/',
  '/Resume/',
  '/2024/04/04/12_action_design_type/',
  '/2024/07/31/action_design_pve/',
  '/2022/03/07/ActionReferencePlayer/',
  '/2022/09/13/ActionReferenceBoss/',
]) {
  assert.equal(sitemapXml.includes(forbidden), false, `Sitemap must exclude ${forbidden}`);
}

// 4. 关键页面结构与 Bug 回归检查
const resumeHtml = fs.readFileSync(path.join(distDir, 'Resume', 'index.html'), 'utf8');
assert.equal(resumeHtml.includes('id="disqus_thread"'), false, 'Resume must not render Disqus');
assert.equal(resumeHtml.includes('git-log-window'), false, 'Resume must not render empty git-log');

const projectHtml = fs.readFileSync(path.join(distDir, 'project', 'index.html'), 'utf8');
assert.equal(projectHtml.includes('git-log-window'), false, 'Project page must not render empty git-log');
assert.match(projectHtml, /<h1\b/, 'Project page must synthesize H1');
assert.match(projectHtml, /<div class="inline-outline toc-inline" id="toc-inline">/, 'Project page must render visible inline TOC');

const vocabHtml = fs.readFileSync(path.join(distDir, '2018', '10', '08', 'game_design_vocabulary', 'index.html'), 'utf8');
assert.match(vocabHtml, /<h1\b/, 'No-H1 post must synthesize H1');
assert.match(vocabHtml, /id="pro"/, 'No-H1 post must render PRO badges');
assert.match(vocabHtml, /<div class="inline-outline toc-inline" id="toc-inline">/, 'No-H1 post must render visible inline TOC');

const gunplaHtml = fs.readFileSync(path.join(distDir, '2022', '03', '16', 'gunpla', 'index.html'), 'utf8');
assert.match(gunplaHtml, /prev\.querySelector\(["']table["']\)/, 'GUNPLA script must support .table-scroll wrapper');
assert.equal(gunplaHtml.includes('console.log(cells[0]'), false, 'GUNPLA script must not contain debug console.log');

const saveCatHtml = fs.readFileSync(path.join(distDir, '2019', '08', '28', 'save_cat', 'index.html'), 'utf8');
assert.equal((saveCatHtml.match(/id="pro"/g) ?? []).length, 1, 'save_cat must contain exactly one #pro');
assert.equal((saveCatHtml.match(/id="toc-inline"/g) ?? []).length, 1, 'save_cat must contain exactly one #toc-inline');
assert.match(
  saveCatHtml,
  /<a href="#救猫咪总结">《救猫咪》总结<\/a><ul><li><a href="#导论">导论<\/a><\/li>/,
  'save_cat TOC must nest 导论 under 《救猫咪》总结'
);

const notFoundHtml = fs.readFileSync(path.join(distDir, '404.html'), 'utf8');
assert.equal(
  notFoundHtml.includes('/^\\/resume\\/?$/i'),
  true,
  '404.html must include /resume/ case-insensitive redirect'
);

// 5. 4 个重定向页轻量模板检查 + 防止 RedirectLayout 样式泄漏至常规文章页
for (const redirectRel of [
  'github/index.html',
  'program/index.html',
  '2024/04/04/12_action_design_type/index.html',
  '2024/07/31/action_design_pve/index.html',
]) {
  const html = fs.readFileSync(path.join(distDir, redirectRel), 'utf8');
  assert.equal(html.includes('id="sidebar"'), false, `${redirectRel} should use lightweight RedirectLayout`);
  assert.match(html, /body\.redirect-page/, `${redirectRel} must scope redirect styles to body.redirect-page`);
  assert.match(html, /<a\s+href="https?:\/\/[^"]+"/, `${redirectRel} must include clickable fallback link`);
}

for (const articleRel of [
  '2024/01/26/dota2/index.html',
  '2024/05/14/ActionGameDesign/index.html',
]) {
  const html = fs.readFileSync(path.join(distDir, articleRel), 'utf8');
  assert.equal(
    /body\s*\{[^}]*max-width\s*:\s*600px/i.test(html),
    false,
    `${articleRel} must not contain leaked RedirectLayout body max-width style`
  );
  assert.equal(
    html.includes('redirect-page'),
    false,
    `${articleRel} must not contain redirect-page styles`
  );
}

// 6. RSS 与 search.json 检查
const feedXml = fs.readFileSync(path.join(distDir, 'feed.xml'), 'utf8');
assert.equal(feedXml.includes('/2025/07/05/collect/'), false, 'RSS must exclude collect archive index');
assert.equal(feedXml.includes('/2022/03/07/ActionReferencePlayer/'), false, 'RSS must exclude noindex posts');
assert.equal(feedXml.includes('/2022/09/13/ActionReferenceBoss/'), false, 'RSS must exclude noindex posts');

const searchData = JSON.parse(fs.readFileSync(path.join(distDir, 'search.json'), 'utf8')) as Array<Record<string, unknown>>;
assert.ok(searchData.length > 0, 'search.json must not be empty');
assert.ok(
  searchData.every((entry) => Array.isArray(entry.headings)),
  'Every search.json entry must include headings array'
);
assert.equal(
  searchData.some((entry) => String(entry.url).includes('ActionReference')),
  false,
  'search.json must exclude noindex archive posts'
);

// 7. 确认无 Tailwind 残留与产出单 JS 模块
const astroFiles = fs.readdirSync(path.join(distDir, '_astro'));
const cssFiles = astroFiles.filter((f) => f.endsWith('.css'));
const jsFiles = astroFiles.filter((f) => f.endsWith('.js'));
assert.equal(cssFiles.length, 1, 'Expected single bundled CSS file in dist/_astro');
assert.equal(jsFiles.length, 1, 'Expected single bundled JS file in dist/_astro');
const bundledCss = fs.readFileSync(path.join(distDir, '_astro', cssFiles[0]), 'utf8');
assert.equal(bundledCss.includes('--tw-rotate-x'), false, 'Bundled CSS must not contain Tailwind utilities');

console.log(
  `PASS: dist verification (${htmlFiles.length} HTML pages, ${searchData.length} search entries, CSS ${(bundledCss.length / 1024).toFixed(1)}KB, JS ${(fs.statSync(path.join(distDir, '_astro', jsFiles[0])).size / 1024).toFixed(1)}KB)`
);
