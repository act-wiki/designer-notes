import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { siteConfig } from '../config.ts';
import { getPostRevisions, type PostRevisionData } from './git.ts';
import { renderMarkdown, stripHtmlToExcerpt, type PostRef } from './markdown.ts';
import {
  findMissingPostListPaths,
  parsePostListGroups,
  resolvePostListGroups,
} from './post-lists.ts';

export interface PostMeta extends PostRef {
  filePath: string;
  routeSlug: string;
  dateSlash: string; // YYYY/MM/DD
  categories: string[];
  layout: 'post' | 'page';
  comments: boolean;
  robots?: string;
  summary?: string;
  frontmatter: Record<string, unknown>;
  rawContent: string;
}

export interface RenderedPost extends PostMeta {
  html: string;
  tocHtml: string;
  excerpt: string;
  revisionData: PostRevisionData;
}

const POST_FILENAME_RE = /^(\d{4})-(\d{2})-(\d{2})-(.+)\.md$/;

function walkMarkdownFiles(dir: string): string[] {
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

function normalizeCategories(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((c) => String(c).trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim().split(/\s+/).filter(Boolean);
  }
  return [];
}

function normalizePermalink(permalink: string): string {
  let normalized = permalink.trim();
  if (!normalized.startsWith('/')) normalized = `/${normalized}`;
  if (!normalized.endsWith('/')) normalized = `${normalized}/`;
  return normalized;
}

function humanizeSlug(slug: string): string {
  return slug
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatDateFromValue(val: unknown, fallbackYmd: string): string {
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

let cachedPostMetas: PostMeta[] | null = null;
let cachedPostMap: Map<string, PostMeta> | null = null;
let cachedHomeSections: Array<{ text: string; items: PostMeta[] }> | null = null;
const renderedCache = new Map<string, Promise<RenderedPost>>();

function isDevMode(): boolean {
  return Boolean((import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV);
}

function readPostMetaFromFile(filePath: string, sourceDir: string): PostMeta | null {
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

  const rawRedirect =
    typeof data.redirect_to === 'string' && data.redirect_to.trim()
      ? data.redirect_to.trim()
      : content.match(/window\.location\.replace\(\s*['"]([^'"]+)['"]\s*\)/)?.[1]?.trim();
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

export function getAllPostMetas(sourceDir = process.cwd()): PostMeta[] {
  const useCache = !isDevMode();
  if (useCache && cachedPostMetas) return cachedPostMetas;

  const postsDir = path.join(sourceDir, '_posts');
  const files = walkMarkdownFiles(postsDir);
  const posts: PostMeta[] = [];

  for (const filePath of files) {
    const meta = readPostMetaFromFile(filePath, sourceDir);
    if (meta) posts.push(meta);
  }

  // 按日期降序排列（与 Jekyll site.posts 顺序一致）
  posts.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.relPath.localeCompare(a.relPath);
  });

  if (useCache) {
    cachedPostMetas = posts;
    cachedPostMap = new Map(posts.map((p) => [p.relPath, p]));
  }
  return posts;
}

export function getPostMap(sourceDir = process.cwd()): Map<string, PostMeta> {
  if (isDevMode()) {
    const posts = getAllPostMetas(sourceDir);
    return new Map(posts.map((p) => [p.relPath, p]));
  }
  if (!cachedPostMap) getAllPostMetas(sourceDir);
  return cachedPostMap!;
}

/**
 * 从 _posts/index.md 的 frontmatter lists 解析首页与侧栏共用的文章分组导航。
 */
export function getHomeSections(
  sourceDir = process.cwd()
): Array<{ text: string; items: PostMeta[] }> {
  const useCache = !isDevMode();
  if (useCache && cachedHomeSections) return cachedHomeSections;

  const indexPath = path.join(sourceDir, '_posts', 'index.md');
  if (!fs.existsSync(indexPath)) {
    const empty: Array<{ text: string; items: PostMeta[] }> = [];
    if (useCache) cachedHomeSections = empty;
    return empty;
  }

  const parsed = matter(fs.readFileSync(indexPath, 'utf8'));
  const groups = parsePostListGroups(parsed.data?.lists);
  const resolved = resolvePostListGroups(groups, getPostMap(sourceDir));
  if (useCache) cachedHomeSections = resolved;
  return resolved;
}

/**
 * 校验 _posts/index.md 与 _posts/collect.md 中的文章路径是否全部存在且未被过滤。
 */
export function validateAllPostLists(
  sourceDir = process.cwd(),
  listFiles = ['_posts/index.md', '_posts/collect.md']
): Array<{ file: string; group: string; relPath: string }> {
  const postMap = getPostMap(sourceDir);
  const missing: Array<{ file: string; group: string; relPath: string }> = [];
  for (const relFile of listFiles) {
    const fullPath = path.join(sourceDir, relFile);
    if (!fs.existsSync(fullPath)) continue;
    const parsed = matter(fs.readFileSync(fullPath, 'utf8'));
    const groups = parsePostListGroups(parsed.data?.lists);
    for (const item of findMissingPostListPaths(groups, postMap)) {
      missing.push({ file: relFile, ...item });
    }
  }
  return missing;
}

export async function renderPost(
  meta: PostMeta,
  sourceDir = process.cwd()
): Promise<RenderedPost> {
  const useCache = !isDevMode();
  if (useCache) {
    const existing = renderedCache.get(meta.relPath);
    if (existing) return existing;
  }

  const promise = (async () => {
    // 开发模式下从磁盘实时重读，避免 Astro getStaticPaths 缓存旧 frontmatter/正文
    const freshMeta = isDevMode()
      ? readPostMetaFromFile(meta.filePath, sourceDir) ?? meta
      : meta;
    const postMap = getPostMap(sourceDir);
    const rendered = await renderMarkdown(freshMeta.rawContent, {
      isPost: freshMeta.layout === 'post',
      enableSections: true,
      categories: freshMeta.categories,
      dateSlash: freshMeta.dateSlash,
      frontmatter: freshMeta.frontmatter,
      postMap,
      sourceDir,
    });

    const revisionData = getPostRevisions(sourceDir, freshMeta.filePath, {
      enabled: siteConfig.gitLog,
      maxCount: siteConfig.revision?.maxCount,
    });

    return {
      ...freshMeta,
      html: rendered.html,
      tocHtml: rendered.tocHtml,
      excerpt: stripHtmlToExcerpt(rendered.html, 200),
      revisionData,
    };
  })();

  if (useCache) {
    renderedCache.set(meta.relPath, promise);
  }
  return promise;
}

export async function getAllRenderedPosts(sourceDir = process.cwd()): Promise<RenderedPost[]> {
  const metas = getAllPostMetas(sourceDir);
  const results: RenderedPost[] = [];
  for (const meta of metas) {
    results.push(await renderPost(meta, sourceDir));
  }
  return results;
}

export interface RenderedStandalonePage {
  title: string;
  url: string;
  layout: 'home' | 'post' | 'page';
  dateSlash: string;
  categories: string[];
  comments: boolean;
  robots?: string;
  html: string;
  tocHtml: string;
  revisionData: PostRevisionData;
}

export async function renderStandaloneMarkdownFile(
  relFilePath: string,
  sourceDir = process.cwd()
): Promise<RenderedStandalonePage> {
  const filePath = path.join(sourceDir, relFilePath);
  const rawFile = fs.readFileSync(filePath, 'utf8');
  const parsed = matter(rawFile);
  const data = (parsed.data ?? {}) as Record<string, unknown>;
  const layout =
    data.layout === 'home' ? 'home' : data.layout === 'post' ? 'post' : 'page';
  const dateYmd = data.date ? formatDateFromValue(data.date, '') : '';
  const dateSlash = dateYmd ? dateYmd.replace(/-/g, '/') : '';
  const categories = normalizeCategories(data.categories);
  const url =
    typeof data.permalink === 'string' && data.permalink.trim()
      ? normalizePermalink(data.permalink)
      : '/';

  const rendered = await renderMarkdown(parsed.content, {
    isPost: layout === 'post',
    enableSections: layout === 'post' || layout === 'page',
    categories,
    dateSlash,
    frontmatter: data,
    postMap: getPostMap(sourceDir),
    sourceDir,
  });

  // 与 Jekyll log.rb 行为一致：页面（pages）不生成 revisions
  return {
    title: typeof data.title === 'string' ? data.title : '',
    url,
    layout,
    dateSlash,
    categories,
    comments: data.comments !== false,
    robots: typeof data.robots === 'string' ? data.robots : undefined,
    html: rendered.html,
    tocHtml: rendered.tocHtml,
    revisionData: { revisions: null, summary: null },
  };
}
