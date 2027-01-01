import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';

export const POST_FILENAME_RE = /^(\d{4})-(\d{2})-(\d{2})-(.+)\.md$/;

export interface PostMeta {
  filePath: string;
  relPath: string;
  title: string;
  url: string;
  routeSlug: string;
  date: string; // YYYY-MM-DD
  dateSlash: string; // YYYY/MM/DD
  categories: string[];
  layout: 'post' | 'page';
  pro: boolean;
  comments: boolean;
  robots?: string;
  summary?: string;
  redirectTo?: string;
  frontmatter: Record<string, unknown>;
  rawContent: string;
}

export function hasNoindexDirective(data: Record<string, unknown>): boolean {
  return typeof data.robots === 'string' && /\bnoindex\b/i.test(data.robots);
}

export function walkMarkdownFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkMarkdownFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      results.push(full);
    }
  }
  return results;
}

export function normalizeCategories(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((c) => String(c).trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim().split(/\s+/).filter(Boolean);
  }
  return [];
}

export function normalizePermalink(permalink: string): string {
  let normalized = permalink.trim();
  if (!normalized.startsWith('/')) normalized = `/${normalized}`;
  if (!normalized.endsWith('/')) normalized = `${normalized}/`;
  return normalized;
}

function normalizeExcludedPath(routePath: string): string {
  return ('/' + routePath.replace(/^\/+|\/+$/g, '')).replace(/\/+$/, '');
}

function humanizeSlug(slug: string): string {
  return slug
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatDateFromValue(val: unknown, fallbackYmd: string): string {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getUTCFullYear();
    const m = String(val.getUTCMonth() + 1).padStart(2, '0');
    const d = String(val.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof val === 'string') {
    const m = val.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  }
  return fallbackYmd;
}

export function readPostMetaFromFile(filePath: string, sourceDir: string): PostMeta | null {
  if (!fs.existsSync(filePath)) return null;

  const basename = path.basename(filePath);
  const match = basename.match(POST_FILENAME_RE);
  const relPath = path.relative(sourceDir, filePath).split(path.sep).join('/');

  // 跳过 _posts/TODO/ 目录下的历史草稿与主题示例文件
  if (relPath.startsWith('_posts/TODO/')) return null;

  const rawFile = fs.readFileSync(filePath, 'utf8');

  let data: Record<string, unknown> = {};
  let content = rawFile;
  if (/^---\r?\n/.test(rawFile)) {
    const parsed = matter(rawFile);
    data = (parsed.data ?? {}) as Record<string, unknown>;
    content = parsed.content;
  }

  // 跳过 _posts/index.md 等首页入口文档以及显式标记为草稿/未发布的文章
  if (data.layout === 'home') return null;
  if (data.draft === true || data.published === false) return null;

  let fallbackDate = '';
  let slug = '';
  if (match) {
    const [, year, month, day, matchedSlug] = match;
    fallbackDate = `${year}-${month}-${day}`;
    slug = matchedSlug;
  } else {
    // 允许 _posts/ 顶层无日期前缀文章（如 _posts/collect.md），需在 frontmatter 中显式声明 date
    const explicitDate = formatDateFromValue(data.date, '');
    if (!explicitDate) return null;
    fallbackDate = explicitDate;
    slug = path.basename(basename, '.md');
  }

  const date = formatDateFromValue(data.date, fallbackDate);
  const [dYear, dMonth, dDay] = date.split('-');
  const url =
    typeof data.permalink === 'string' && data.permalink.trim()
      ? normalizePermalink(data.permalink)
      : `/${dYear}/${dMonth}/${dDay}/${slug}/`;

  const title =
    typeof data.title === 'string' && data.title.trim()
      ? data.title.trim()
      : humanizeSlug(slug);

  // 仅通过 frontmatter redirect_to 识别外链跳转，避免正文代码块讨论 window.location.replace 时误触发
  const rawRedirect =
    typeof data.redirect_to === 'string' && data.redirect_to.trim()
      ? data.redirect_to.trim()
      : undefined;
  const redirectTo = rawRedirect || undefined;

  return {
    filePath,
    relPath,
    title,
    url,
    routeSlug: url.replace(/^\/|\/$/g, ''),
    date,
    dateSlash: `${dYear}/${dMonth}/${dDay}`,
    categories: normalizeCategories(data.categories),
    layout: data.layout === 'page' ? 'page' : 'post',
    pro: Boolean(data.pro),
    comments: redirectTo ? false : data.comments !== false,
    robots:
      typeof data.robots === 'string'
        ? data.robots
        : redirectTo
          ? 'noindex, nofollow'
          : undefined,
    summary: typeof data.summary === 'string' ? data.summary : undefined,
    redirectTo,
    frontmatter: data,
    rawContent: content,
  };
}

export function collectExcludedSitemapPaths(rootDir = process.cwd()): Set<string> {
  const excluded = new Set(['/github', '/program', '/404', '/404.html']);

  const pagesDir = path.join(rootDir, 'src', 'data', 'pages');
  for (const filePath of walkMarkdownFiles(pagesDir)) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = /^---\r?\n/.test(raw) ? matter(raw) : { data: {} };
    const data = (parsed.data ?? {}) as Record<string, unknown>;
    if (hasNoindexDirective(data) && typeof data.permalink === 'string' && data.permalink.trim()) {
      excluded.add(normalizeExcludedPath(data.permalink.trim()));
    }
  }

  const postsDir = path.join(rootDir, '_posts');
  for (const filePath of walkMarkdownFiles(postsDir)) {
    const meta = readPostMetaFromFile(filePath, rootDir);
    if (!meta) continue;
    if (meta.redirectTo || hasNoindexDirective(meta.frontmatter)) {
      excluded.add(normalizeExcludedPath(meta.url));
    }
  }

  return excluded;
}

/**
 * 返回所有参与生产的 Markdown 文件路径（排除 _posts/TODO/、draft、published: false、redirect_to），
 * 并包含 _posts/index.md 与 src/data/pages/*.md。
 */
export function getPublishedMarkdownFiles(rootDir = process.cwd()): string[] {
  const files: string[] = [];

  const indexPath = path.join(rootDir, '_posts', 'index.md');
  if (fs.existsSync(indexPath)) {
    files.push(indexPath);
  }

  const pagesDir = path.join(rootDir, 'src', 'data', 'pages');
  for (const filePath of walkMarkdownFiles(pagesDir)) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = /^---\r?\n/.test(raw) ? matter(raw) : { data: {} };
    const data = (parsed.data ?? {}) as Record<string, unknown>;
    if (data.draft === true || data.published === false) continue;
    files.push(filePath);
  }

  const postsDir = path.join(rootDir, '_posts');
  for (const filePath of walkMarkdownFiles(postsDir)) {
    const meta = readPostMetaFromFile(filePath, rootDir);
    if (!meta || meta.redirectTo) continue;
    files.push(filePath);
  }

  return files;
}
