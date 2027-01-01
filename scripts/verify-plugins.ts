// Run with: npm run verify:plugins
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import rehypeRaw from 'rehype-raw';
import rehypeStringify from 'rehype-stringify';
import { renderArbTable, resetArbCache } from '../src/lib/arb.ts';
import {
  clearGitCaches,
  getPostRevisions,
  parseGitHubNwo,
} from '../src/lib/git.ts';
import {
  loadResponsiveImagesManifest,
  rehypeResponsiveImages,
  resetResponsiveImagesManifestCache,
} from '../src/lib/responsive-images.ts';
import { renderMarkdown, stripHtmlToExcerpt, type PostRef } from '../src/lib/markdown.ts';
import { extractReferencedAssetsFromContent } from '../src/integrations/site-assets.ts';
import {
  collectExcludedSitemapPaths,
  readPostMetaFromFile,
} from '../src/lib/post-meta.ts';
import { findMissingPostListPaths } from '../src/lib/post-lists.ts';
import {
  clearPostsCaches,
  getAllPostMetas,
  validateAllPostLists,
} from '../src/lib/posts.ts';
import { rehypeSectionProcessor } from '../src/lib/section-processor.ts';

function withTempDir(prefix: string, fn: (dir: string) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function withTempDirAsync(prefix: string, fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// 1. GitHub NWO parsing
assert.equal(parseGitHubNwo('https://github.com/act-wiki/designer-notes.git'), 'act-wiki/designer-notes');
assert.equal(parseGitHubNwo('https://github.com/act-wiki/designer-notes'), 'act-wiki/designer-notes');
assert.equal(parseGitHubNwo('git@github.com:act-wiki/designer-notes.git'), 'act-wiki/designer-notes');
assert.equal(parseGitHubNwo(''), null);

// 2. Git revision fixture (25 commits)
withTempDir('revision-fixture-', (dir) => {
  const article = '_posts/2.游戏AI/2021-07-19-GameAI.md';
  const fullPath = path.join(dir, article);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  execFileSync('git', ['-C', dir, 'init', '-q']);
  execFileSync('git', ['-C', dir, 'config', 'core.autocrlf', 'false']);
  execFileSync('git', ['-C', dir, 'config', 'user.name', 'fixture']);
  execFileSync('git', ['-C', dir, 'config', 'user.email', 'fixture@example.com']);

  const baseEpoch = Date.UTC(2020, 0, 1, 12, 0, 0);
  for (let i = 0; i < 25; i++) {
    const dt = new Date(baseEpoch + i * 3600 * 1000);
    const stamp = `${dt.toISOString().slice(0, 19)} +0000`;
    fs.writeFileSync(fullPath, `# GameAI ${i}\n`);
    const env = { ...process.env, GIT_AUTHOR_DATE: stamp, GIT_COMMITTER_DATE: stamp };
    execFileSync('git', ['-C', dir, 'add', '-A'], { env });
    execFileSync('git', ['-C', dir, 'commit', '-q', '-m', `commit ${i}`], { env });
  }

  clearGitCaches();
  const history = execFileSync('git', ['-C', dir, 'log', '--follow', '--format=%ci', '--', article], {
    encoding: 'utf8',
  })
    .trim()
    .split(/\r?\n/);

  const limited = getPostRevisions(dir, article, { maxCount: 2 });
  assert.ok(limited.summary && limited.revisions);
  assert.equal(limited.summary.createdAt, history[history.length - 1], 'Creation date must use full history');
  assert.equal(limited.summary.count, history.length, 'Count must include full history');
  assert.deepEqual(
    limited.revisions.slice(-3).map((r) => r.date),
    history.slice(-3),
    'Keep the oldest three entries after omission'
  );
  assert.equal(
    limited.revisions.filter((r) => r.omitted).length,
    1,
    'Long history must have one omission marker'
  );
  assert.notEqual(limited.summary.createdAt, limited.revisions[1].date, 'Fixture must exceed display limit');

  const defaultResult = getPostRevisions(dir, article);
  assert.ok(defaultResult.revisions);
  assert.equal(defaultResult.revisions.length, 21, 'Default long history displays 17 recent, omission, 3 oldest');
  assert.equal(defaultResult.revisions[17].omitted, true, 'Omission follows the recent 17 entries');

  const disabled = getPostRevisions(dir, article, { enabled: false });
  assert.equal(disabled.revisions, null);
  assert.equal(disabled.summary, null);
});

// 2.5 Legacy git log merge fixture
withTempDir('legacy-revision-fixture-', (dir) => {
  const oldPost = '_posts/old-post.md';
  const newPost = '_posts/new-post.md';
  const oldPath = path.join(dir, oldPost);
  const newPath = path.join(dir, newPost);
  fs.mkdirSync(path.dirname(oldPath), { recursive: true });
  fs.mkdirSync(path.join(dir, '_data'), { recursive: true });

  execFileSync('git', ['-C', dir, 'init', '-q']);
  execFileSync('git', ['-C', dir, 'config', 'core.autocrlf', 'false']);
  execFileSync('git', ['-C', dir, 'config', 'user.name', 'fixture']);
  execFileSync('git', ['-C', dir, 'config', 'user.email', 'fixture@example.com']);

  fs.writeFileSync(oldPath, '# Old Post\n');
  execFileSync('git', ['-C', dir, 'add', '-A']);
  execFileSync('git', ['-C', dir, 'commit', '-q', '-m', 'Initial commit: reinit'], {
    env: {
      ...process.env,
      GIT_AUTHOR_DATE: '2026-10-18 17:40:18 +0800',
      GIT_COMMITTER_DATE: '2026-10-18 17:40:18 +0800',
    },
  });
  const reinitHash = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

  fs.writeFileSync(oldPath, '# Old Post updated\n');
  fs.writeFileSync(newPath, '# New Post\n');
  execFileSync('git', ['-C', dir, 'add', '-A']);
  execFileSync('git', ['-C', dir, 'commit', '-q', '-m', 'post-reinit update'], {
    env: {
      ...process.env,
      GIT_AUTHOR_DATE: '2026-12-08 03:00:00 +0800',
      GIT_COMMITTER_DATE: '2026-12-08 03:00:00 +0800',
    },
  });

  fs.writeFileSync(
    path.join(dir, '_data', 'legacy_git_log.json'),
    JSON.stringify({
      reinitCommit: reinitHash,
      posts: {
        [oldPost]: [
          { date: '2024-05-14 12:00:00 +0800', author: 'jskyzero', message: 'legacy edit' },
          { date: '2021-07-19 10:00:00 +0800', author: 'jskyzero', message: 'legacy create' },
        ],
      },
    })
  );

  clearGitCaches();
  const merged = getPostRevisions(dir, oldPost);
  assert.ok(merged.summary && merged.revisions);
  assert.equal(merged.summary.count, 3, 'Merged old post should skip reinit commit and count new + legacy');
  assert.equal(merged.summary.createdAt, '2021-07-19 10:00:00 +0800');
  assert.equal(merged.summary.updatedAt, '2026-12-08 03:00:00 +0800');
  assert.equal(
    merged.revisions.some((r) => r.message === 'Initial commit: reinit'),
    false,
    'Synthetic reinit commit must be omitted when legacy history exists'
  );

  const brandNew = getPostRevisions(dir, newPost);
  assert.ok(brandNew.summary && brandNew.revisions);
  assert.equal(brandNew.summary.count, 1, 'New post without legacy entry uses current git log directly');
  assert.equal(brandNew.revisions[0].message, 'post-reinit update');
});

// 3. Responsive images plugin fixture
withTempDir('responsive-plugin-', (dir) => {
  fs.mkdirSync(path.join(dir, '_data'), { recursive: true });
  const manifestFile = path.join(dir, '_data', 'responsive_images.json');
  fs.writeFileSync(
    manifestFile,
    JSON.stringify({
      '/assets/img/test.png': {
        width: 1600,
        height: 900,
        fullSrc: '/assets/generated/img/test-1600.webp',
        webp: [{ src: '/assets/generated/img/test-600.webp', width: 600 }],
      },
    })
  );

  resetResponsiveImagesManifestCache(dir);
  const inputHtml =
    '<div><img src="/assets/img/test.png" alt="A &amp; B" class="diagram" style="width:50%" title="details" data-test="kept" loading="lazy"><picture><img src="/assets/img/test.png"></picture></div>';

  const output = String(
    unified()
      .use(remarkParse)
      .use(remarkRehype, { allowDangerousHtml: true })
      .use(rehypeRaw)
      .use(rehypeResponsiveImages, { sourceDir: dir })
      .use(rehypeStringify, { allowDangerousHtml: true })
      .processSync(inputHtml)
  );

  assert.match(output, /<picture><source type="image\/webp" srcset="\/assets\/generated\/img\/test-600\.webp 600w"/);
  assert.match(output, /<img src="\/assets\/generated\/img\/test-1600\.webp"/);
  assert.match(output, /class="diagram"/);
  assert.match(output, /style="width:50%"/);
  assert.match(output, /title="details"/);
  assert.match(output, /data-test="kept"/);
  assert.match(output, /alt="A &#x26; B"|alt="A &amp; B"/);
  assert.match(output, /loading="lazy"/);
  assert.match(output, /width="1600"/);
  assert.match(output, /height="900"/);
  assert.equal((output.match(/<picture>/g) ?? []).length, 2, 'Existing picture must not be wrapped again');
  assert.equal((output.match(/<source /g) ?? []).length, 1, 'Existing picture must remain untouched');

  const cached = loadResponsiveImagesManifest(dir);
  fs.writeFileSync(manifestFile, '{}');
  assert.equal(loadResponsiveImagesManifest(dir), cached, 'Manifest must be cached per build');
  resetResponsiveImagesManifestCache(dir);
  assert.equal(Object.keys(loadResponsiveImagesManifest(dir)).length, 0, 'Reset must reload manifest');
});

// 4. Section processor fixture (normal H1 + no-H1 fallbacks + zero-heading post)
{
  const input = '<h1 id="title">Title</h1><p>Intro</p><h2 id="s1">Sec 1</h2><p>Body 1</p><h3 id="s1-1">Sub 1</h3><p>Sub body</p>';
  const file = unified()
    .use(remarkParse)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSectionProcessor, { isPost: true, categories: ['游戏开发-水文'], date: '2026/05/01' })
    .use(rehypeStringify, { allowDangerousHtml: true })
    .processSync(input);

  const html = String(file);
  assert.match(html, /id="pro"/, 'Post should render PRO metadata badges');
  assert.equal(html.includes('img.shields.io/badge/'), false, 'PRO badges must avoid /badge/ slash-404 URLs');
  assert.match(
    html,
    /https:\/\/img\.shields\.io\/static\/v1\?label=%E6%97%A5%E6%9C%9F(?:&#x26;|&amp;|&)message=2026%2F05%2F01(?:&#x26;|&amp;|&)color=brightgreen(?:&#x26;|&amp;|&)style=flat/,
    'Date badge should encode YYYY/MM/DD safely via static/v1 query parameters'
  );
  assert.match(
    html,
    /message=%E6%B8%B8%E6%88%8F%E5%BC%80%E5%8F%91-%E6%B0%B4%E6%96%87/,
    'Hyphenated category names must remain intact in message parameter'
  );
  assert.match(html, /height="20"/, 'PRO badges must declare intrinsic height to avoid CLS');
  assert.match(html, /id="toc-inline"/, 'Document with h1 should render inline TOC');
  assert.match(html, /<span class="heading-counter">1\.<\/span>/, 'h2 should be numbered 1.');
  assert.match(html, /<span class="heading-counter">1\.1\.<\/span>/, 'h3 should be numbered 1.1.');
  assert.match(html, /<section class="content-section">/, 'Headings should be wrapped in content-section');
  assert.match(String(file.data.tocHtml), /href="#s1-1"/, 'Sidebar TOC should include nested headings');
  assert.deepEqual(file.data.headings, ['Sec 1', 'Sub 1'], 'Searchable headings should collect h2-h4');

  // No-H1 post: do NOT synthesize <h1>, do NOT emit #pro or #toc-inline; keep sidebar TOC intact
  const noH1Input = '<p>Lead intro</p><!--more--><h2 id="a">Part A</h2><p>Body</p>';
  const noH1File = unified()
    .use(remarkParse)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSectionProcessor, { isPost: true, categories: ['测试'], date: '2026/06/01' })
    .use(rehypeStringify, { allowDangerousHtml: true })
    .processSync(noH1Input);
  const noH1Html = String(noH1File);
  assert.equal(noH1Html.includes('<h1'), false, 'No-H1 post must not synthesize extra <h1>');
  assert.equal(noH1Html.includes('id="pro"'), false, 'No-H1 post must not emit #pro badges');
  assert.equal(noH1Html.includes('id="toc-inline"'), false, 'No-H1 post must not emit #toc-inline');
  assert.match(noH1Html, /<span class="heading-counter">1\.<\/span>/, 'No-H1 heading should still be numbered');
  assert.equal(
    String(noH1File.data.tocHtml),
    '<ul><li><a href="#a" data-toc-num="1">Part A</a></li></ul>'
  );

  // Skipped heading level (only H3 without H1/H2, like gamefeeling.md): normalize depth to 1. instead of 0.1., no #pro or #toc-inline
  const skippedH2File = unified()
    .use(remarkParse)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSectionProcessor, { isPost: true, categories: ['阅读笔记'], date: '2026/06/01' })
    .use(rehypeStringify, { allowDangerousHtml: true })
    .processSync('<h3 id="only-h3">动作向左</h3><p>Body</p>');
  const skippedH2Html = String(skippedH2File);
  assert.equal(skippedH2Html.includes('<h1'), false, 'Must not synthesize extra <h1>');
  assert.equal(skippedH2Html.includes('id="pro"'), false, 'Must not emit #pro badges without <h1>');
  assert.equal(skippedH2Html.includes('id="toc-inline"'), false, 'Must not emit #toc-inline without <h1>');
  assert.equal(skippedH2Html.includes('0.1.'), false, 'Skipped H2 must not produce 0.1. counter');
  assert.match(skippedH2Html, /<span class="heading-counter">1\.<\/span>/);
  assert.match(String(skippedH2File.data.tocHtml), /data-toc-num="1"/);

  // H1 with slash splits into <br> inside #toc-inline at build time (zero client-side DOM reflow)
  const slashH1File = unified()
    .use(remarkParse)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSectionProcessor, { isPost: true, categories: ['测试'], date: '2026/06/01' })
    .use(rehypeStringify, { allowDangerousHtml: true })
    .processSync('<h1 id="dual">中文 / English</h1><h2 id="s">节</h2>');
  assert.match(String(slashH1File), /aria-label="中文 \/ English">中文<br>English<\/a>/);
  assert.equal(String(slashH1File.data.tocHtml).includes('<br>'), false, 'Sidebar TOC keeps single-line root title');

  // Zero-heading post: keep original content untouched (no synthetic <h1>, no empty TOC)
  const zeroHeadingFile = unified()
    .use(remarkParse)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSectionProcessor, { isPost: true, categories: ['游戏AI'], date: '2026/06/01' })
    .use(rehypeStringify, { allowDangerousHtml: true })
    .processSync('<p>Gallery</p>');
  const zeroHeadingHtml = String(zeroHeadingFile);
  assert.equal(zeroHeadingHtml.includes('<h1'), false, 'Zero-heading post must not synthesize <h1>');
  assert.equal(zeroHeadingHtml.includes('id="toc-inline"'), false, 'Zero-heading post must not render empty TOC');
  assert.equal(zeroHeadingFile.data.tocHtml, '');

  // Leading h2 before h1 (like save_cat.md): single #pro, single #toc-inline, continuous numbering without duplicate 1.
  const h2BeforeH1 = '<h2 id="pre">前言</h2><p>Intro</p><h1 id="main">主标题</h1><h2 id="sub">导论</h2><p>Body</p>';
  const h2BeforeH1File = unified()
    .use(remarkParse)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSectionProcessor, { isPost: true, categories: ['阅读笔记'], date: '2026/06/01' })
    .use(rehypeStringify, { allowDangerousHtml: true })
    .processSync(h2BeforeH1);
  const h2BeforeH1Html = String(h2BeforeH1File);
  assert.equal((h2BeforeH1Html.match(/id="pro"/g) ?? []).length, 1, 'Leading h2 before h1 must emit only one #pro');
  assert.equal((h2BeforeH1Html.match(/id="toc-inline"/g) ?? []).length, 1, 'Leading h2 before h1 must emit only one #toc-inline');
  assert.equal(
    String(h2BeforeH1File.data.tocHtml),
    '<ul><li><a href="#pre" data-toc-num="1">前言</a></li><li><a href="#main">主标题</a><ul><li><a href="#sub" data-toc-num="2">导论</a></li></ul></li></ul>',
    'H2 following first H1 must continue numbering after leading H2 and nest inside H1 ul'
  );
}

// 5. HTML-commented Markdown tables, ARB escaping, lowercase lang normalization, escaped pipes & IAL alignment
{
  const commentedTableMd = [
    '# Project',
    '',
    '<!-- |时间|标签|课题|',
    '|--|--|--|',
    '|待定|游戏设计|UNREAL初步| -->',
    '',
    '正常正文',
  ].join('\n');

  const renderedCommented = await renderMarkdown(commentedTableMd, {
    isPost: false,
    enableSections: false,
  });
  assert.equal(renderedCommented.html.includes('<pre'), false, 'Commented table must not leak </tr> code blocks');
  assert.equal(renderedCommented.html.includes('<table>'), false, 'Commented table must stay commented out');
  assert.match(renderedCommented.html, /正常正文/);

  const renderedArb = await renderMarkdown('{% include arb.html filter="AC6" %}', {
    isPost: false,
    enableSections: false,
  });
  assert.match(renderedArb.html, /<div class="table-scroll"><table>[\s\S]*<td>HC Helicopter<\/td>[\s\S]*<\/table><\/div>/);
  assert.equal(renderedArb.html.includes('<pre'), false, 'ARB table with empty cells must not split into code blocks');

  // ARB HTML escaping
  withTempDir('arb-escape-', (dir) => {
    fs.mkdirSync(path.join(dir, '_data'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '_data', 'ARB.csv'),
      'game,boss,feature,skills\nTEST,"Boss <1>","A & B","X > Y"\n'
    );
    resetArbCache(dir);
    const tableHtml = renderArbTable('TEST', dir);
    assert.match(tableHtml, /<td>Boss &lt;1&gt;<\/td>/);
    assert.match(tableHtml, /<td>A &amp; B<\/td>/);
    assert.match(tableHtml, /<td>X &gt; Y<\/td>/);
  });

  // Lowercase Bash fence + Shiki
  const renderedCode = await renderMarkdown('```Bash\necho "hi"\n```', {
    isPost: false,
    enableSections: false,
  });
  assert.match(renderedCode.html, /<div class="code-window"><pre[\s\S]*class="shiki monokai"[\s\S]*<\/pre><\/div>/);
  assert.match(renderedCode.html, /style="color:#/, 'Uppercase Bash fence should be normalized and highlighted by Shiki');

  // Table escaped pipes & inline code pipes + GFM+IAL alignment
  const pipeTableMd = [
    '|列1|列2|列3|',
    '|:---|:---:|---:|',
    '|a\\|b|`c|d`|e|',
    '{: .nowrap-col-1}',
  ].join('\n');
  const renderedPipe = await renderMarkdown(pipeTableMd, {
    isPost: false,
    enableSections: false,
  });
  assert.match(renderedPipe.html, /<table class="nowrap-col-1">/);
  assert.match(renderedPipe.html, /<th style="text-align:center">列2<\/th>/);
  assert.match(renderedPipe.html, /<td style="text-align:right">e<\/td>/);
  assert.match(renderedPipe.html, /<td style="text-align:left">a\|b<\/td>/);
  assert.match(renderedPipe.html, /<code>c\|d<\/code>/);

  // Nested 4-backtick & ~~~ code fences must not leak inner tables or bold punctuation
  const nestedFenceMd = [
    '````markdown',
    '```js',
    '|不是表格|也不处理|',
    '```',
    '````',
    '',
    '~~~text',
    '|同样不是表格|保持原样|',
    '~~~',
  ].join('\n');
  const renderedNestedFence = await renderMarkdown(nestedFenceMd, {
    isPost: false,
    enableSections: false,
  });
  assert.equal(renderedNestedFence.html.includes('<table>'), false, 'Tables inside 4-backtick or ~~~ fences must not be converted');

  // Build-time static Mermaid SVG rendering (zero client JS, zero Google Fonts import)
  const renderedMermaid = await renderMarkdown(
    '{% mermaid %}\ngraph LR;\nA[输入] --处理--> B(输出);\n{% endmermaid %}',
    { isPost: false, enableSections: false }
  );
  assert.match(renderedMermaid.html, /<div class="mermaid"><svg\b/);
  assert.match(renderedMermaid.html, /处理/);
  assert.equal(renderedMermaid.html.includes('mermaid.min.js'), false);
  assert.equal(renderedMermaid.html.includes('fonts.googleapis.com'), false);

  // Excerpt stripping & asset scanner scope
  const cleanExcerpt = stripHtmlToExcerpt(
    '<h1>文章标题</h1><h2><span class="heading-counter">1.</span><span class="heading-label">小节</span></h2><p>正文摘要。</p>'
  );
  assert.equal(cleanExcerpt, '小节 正文摘要。');
  assert.equal(
    extractReferencedAssetsFromContent('{"excerpt":"示例 /assets/fake.drawio 路径"}', '.json').size,
    0,
    'Asset scanner must ignore plain-text paths inside JSON search index'
  );
  assert.equal(
    extractReferencedAssetsFromContent('<img src="/assets/img/a.png" data-full-src="/assets/generated/img/a.webp">', '.html').has(
      'generated/img/a.webp'
    ),
    true,
    'Asset scanner must extract data-full-src high-res WebP references'
  );
}

// 6. Kramdown image paths with spaces & parentheses + URL-encoded responsive srcset
await withTempDirAsync('space-image-fixture-', async (dir) => {
  fs.mkdirSync(path.join(dir, '_data'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, '_data', 'responsive_images.json'),
    JSON.stringify({
      '/assets/img/skill/RandomInGameAI/1 (9).JPG': {
        width: 960,
        height: 540,
        webp: [{ src: '/assets/generated/img/skill/RandomInGameAI/1 (9).JPG-hash-480.webp', width: 480 }],
      },
    })
  );
  resetResponsiveImagesManifestCache(dir);

  const md = [
    '![](/assets/img/skill/RandomInGameAI/1 (9).JPG)',
    '',
    '![alt](https://example.com/icon.png "Logo Title")',
    '',
    '`![](/assets/img/skill/RandomInGameAI/1 (9).JPG)`',
  ].join('\n');

  const rendered = await renderMarkdown(md, {
    isPost: false,
    enableSections: false,
    sourceDir: dir,
  });

  assert.match(
    rendered.html,
    /<picture><source type="image\/webp" srcset="\/assets\/generated\/img\/skill\/RandomInGameAI\/1%20\(9\)\.JPG-hash-480\.webp 480w"/,
    'Responsive srcset must percent-encode spaces and match unencoded manifest keys'
  );
  assert.match(
    rendered.html,
    /<img src="\/assets\/generated\/img\/skill\/RandomInGameAI\/1%20\(9\)\.JPG-hash-480\.webp"/,
    'Kramdown image with spaces and parentheses must render as <img> pointing to generated WebP'
  );
  assert.match(rendered.html, /<img src="https:\/\/example\.com\/icon\.png" alt="alt" title="Logo Title">/);
  assert.match(rendered.html, /<code>!\[\]\(\/assets\/img\/skill\/RandomInGameAI\/1 \(9\)\.JPG\)<\/code>/);
});

// 7. Unified post-list rendering with configurable date_format (index.md YYYY-MM-DD vs collect.md YYYY-MM)
{
  const postMap = new Map<string, PostRef>([
    [
      '_posts/sample/2024-05-14-demo.md',
      {
        relPath: '_posts/sample/2024-05-14-demo.md',
        title: '动作游戏的本质',
        url: '/2024/05/14/demo/',
        date: '2024-05-14',
        pro: true,
      },
    ],
  ]);

  const frontmatter = {
    lists: [{ text: '动作游戏设计', posts: ['_posts/sample/2024-05-14-demo.md'] }],
  };

  const fullDateMd =
    '{% for list in page.lists %}\n{% include lists.html posts=list.posts text=list.text date_format="YYYY-MM-DD" %}\n{% endfor %}';
  const renderedFull = await renderMarkdown(fullDateMd, {
    isPost: false,
    enableSections: false,
    frontmatter,
    postMap,
  });
  assert.match(renderedFull.html, /<div class="post-list-group">/);
  assert.match(renderedFull.html, /<p class="post-list__title">动作游戏设计<\/p>\s*<ul class="post-list">/);
  assert.match(renderedFull.html, /\[2024-05-14\](?:&nbsp;|\u00a0)<a href="\/2024\/05\/14\/demo\/">动作游戏的本质<\/a>⭐️/);

  const ymDateMd =
    '{% for list in page.lists %}\n{% include lists.html posts=list.posts text=list.text %}\n{% endfor %}';
  const renderedYm = await renderMarkdown(ymDateMd, {
    isPost: false,
    enableSections: false,
    frontmatter,
    postMap,
  });
  assert.match(renderedYm.html, /\[2024-05\](?:&nbsp;|\u00a0)<a href="\/2024\/05\/14\/demo\/">动作游戏的本质<\/a>⭐️/);

  postMap.set('_posts/sample/2024-04-04-ext.md', {
    relPath: '_posts/sample/2024-04-04-ext.md',
    title: '外部文档',
    url: '/2024/04/04/ext/',
    date: '2024-04-04',
    pro: false,
    redirectTo: 'https://docs.qq.com/slide/demo',
  });
  const extRendered = await renderMarkdown(fullDateMd, {
    isPost: false,
    enableSections: false,
    frontmatter: {
      lists: [{ text: '外链', posts: ['_posts/sample/2024-04-04-ext.md'] }],
    },
    postMap,
  });
  assert.match(
    extRendered.html,
    /<a href="https:\/\/docs\.qq\.com\/slide\/demo" target="_blank" rel="noopener noreferrer">外部文档<\/a>/
  );

  const missing = findMissingPostListPaths(
    [{ text: '分组', posts: ['_posts/sample/2024-05-14-demo.md', '_posts/missing.md'] }],
    postMap
  );
  assert.deepEqual(missing, [{ group: '分组', relPath: '_posts/missing.md' }]);
}

// 8. post-meta: Chinese slug noindex sitemap exclusion, no false redirect from code block, cache isolation
withTempDir('post-meta-fixture-', (dir) => {
  const postsDir = path.join(dir, '_posts');
  fs.mkdirSync(postsDir, { recursive: true });
  const zhNoindex = path.join(postsDir, '2026-01-01-中文草稿.md');
  fs.writeFileSync(zhNoindex, '---\ntitle: 中文\nrobots: noindex, nofollow\n---\n内容\n');
  const codePost = path.join(postsDir, '2026-01-02-js-demo.md');
  fs.writeFileSync(
    codePost,
    '---\ntitle: JS示例\n---\n```js\nwindow.location.replace("https://example.com");\n```\n'
  );

  const codeMeta = readPostMetaFromFile(codePost, dir);
  assert.ok(codeMeta);
  assert.equal(codeMeta.redirectTo, undefined, 'Code block discussion of window.location.replace must not trigger redirect');

  const excluded = collectExcludedSitemapPaths(dir);
  assert.equal(excluded.has('/2026/01/01/中文草稿'), true, 'Chinese noindex slug must be in excluded sitemap paths');
  assert.equal(excluded.has('/2026/01/02/js-demo'), false);

  clearPostsCaches(dir);
  assert.equal(getAllPostMetas(dir).length, 2, 'Fixture dir cache must be isolated from repo posts');
});

// 9. Real repository post-list integrity, TODO/draft exclusion & redirect_to metadata
{
  assert.deepEqual(
    validateAllPostLists(),
    [],
    '_posts/index.md and _posts/collect.md must not contain dead or draft post paths'
  );

  const allPosts = getAllPostMetas();
  assert.equal(
    allPosts.some((p) => p.relPath.startsWith('_posts/TODO/')),
    false,
    '_posts/TODO/ files must be excluded from build'
  );
  assert.equal(
    allPosts.some((p) => p.relPath.endsWith('2025-03-16-ActionGameDesign2.md')),
    false,
    'Draft posts (draft: true) must be excluded from build'
  );

  const redirectPost = allPosts.find((p) => p.relPath.endsWith('2024-04-04-12_action_design_type.md'));
  assert.ok(redirectPost, 'External redirect post meta should still exist for route compatibility');
  assert.equal(redirectPost.redirectTo, 'https://docs.qq.com/slide/DUmNkc2dhcVRXdWZa');
  assert.equal(redirectPost.robots, 'noindex, nofollow');
  assert.equal(redirectPost.comments, false);
}

console.log('PASS: all plugin, markdown, section fallback, ARB escaping, post-meta, and cache isolation checks');
