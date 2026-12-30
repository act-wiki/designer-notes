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
import { renderMarkdown, type PostRef } from '../src/lib/markdown.ts';
import { findMissingPostListPaths } from '../src/lib/post-lists.ts';
import { getAllPostMetas, validateAllPostLists } from '../src/lib/posts.ts';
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
        width: 800,
        height: 600,
        webp: [{ src: '/assets/generated/img/test.webp', width: 480 }],
      },
    })
  );

  resetResponsiveImagesManifestCache(dir);
  const inputHtml =
    '<div><img src="/notes/assets/img/test.png" alt="A &amp; B" class="diagram" style="width:50%" title="details" data-test="kept" loading="lazy"><picture><img src="/notes/assets/img/test.png"></picture></div>';

  const output = String(
    unified()
      .use(remarkParse)
      .use(remarkRehype, { allowDangerousHtml: true })
      .use(rehypeRaw)
      .use(rehypeResponsiveImages, { sourceDir: dir, baseurl: '/notes' })
      .use(rehypeStringify, { allowDangerousHtml: true })
      .processSync(inputHtml)
  );

  assert.match(output, /<picture><source type="image\/webp" srcset="\/notes\/assets\/generated\/img\/test\.webp 480w"/);
  assert.match(output, /class="diagram"/);
  assert.match(output, /style="width:50%"/);
  assert.match(output, /title="details"/);
  assert.match(output, /data-test="kept"/);
  assert.match(output, /alt="A &#x26; B"|alt="A &amp; B"/);
  assert.match(output, /loading="lazy"/);
  assert.match(output, /width="800"/);
  assert.match(output, /height="600"/);
  assert.equal((output.match(/<picture>/g) ?? []).length, 2, 'Existing picture must not be wrapped again');
  assert.equal((output.match(/<source /g) ?? []).length, 1, 'Existing picture must remain untouched');

  const cached = loadResponsiveImagesManifest(dir);
  fs.writeFileSync(manifestFile, '{}');
  assert.equal(loadResponsiveImagesManifest(dir), cached, 'Manifest must be cached per build');
  resetResponsiveImagesManifestCache(dir);
  assert.equal(Object.keys(loadResponsiveImagesManifest(dir)).length, 0, 'Reset must reload manifest');
});

// 4. Section processor fixture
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
}

// 5. HTML-commented Markdown tables & ARB tables must not produce accidental code blocks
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

  const renderedCode = await renderMarkdown('```ts\nconst x = 1;\n```', {
    isPost: false,
    enableSections: false,
  });
  assert.match(renderedCode.html, /<div class="code-window"><pre[\s\S]*<\/pre><\/div>/, 'Code blocks must be wrapped in .code-window');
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
    /<img src="\/assets\/img\/skill\/RandomInGameAI\/1%20\(9\)\.JPG"/,
    'Kramdown image with spaces and parentheses must render as <img>'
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

  // Redirect post in list renders direct external link with target="_blank"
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

  // Dead path detection
  const missing = findMissingPostListPaths(
    [{ text: '分组', posts: ['_posts/sample/2024-05-14-demo.md', '_posts/missing.md'] }],
    postMap
  );
  assert.deepEqual(missing, [{ group: '分组', relPath: '_posts/missing.md' }]);
}

// 8. Real repository post-list integrity, TODO/draft exclusion & redirect_to metadata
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

console.log('PASS: revision date/config switch, image attributes/entities/baseurl, existing pictures, manifest cache/reset, section processor');
