import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { siteConfig } from '../config.ts';
import { getPostRevisions, type PostRevisionData } from './git.ts';
import { renderMarkdown, stripHtmlToExcerpt, type PostRef } from './markdown.ts';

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
const renderedCache = new Map<string, Promise<RenderedPost>>();

export function getAllPostMetas(sourceDir = process.cwd()): PostMeta[] {
  if (cachedPostMetas) return cachedPostMetas;

  const postsDir = path.join(sourceDir, '_posts');
  const files = walkMarkdownFiles(postsDir);
  const posts: PostMeta[] = [];

  for (const filePath of files) {
    const basename = path.basename(filePath);
    const match = basename.match(POST_FILENAME_RE);
    if (!match) continue; // 与 Jekyll 保持一致：仅收录 YYYY-MM-DD-<slug>.md

    const [, year, month, day, slug] = match;
    const relPath = path.relative(sourceDir, filePath).split(path.sep).join('/');
    const rawFile = fs.readFileSync(filePath, 'utf8');

    let data: Record<string, unknown> = {};
    let content = rawFile;
    if (/^---\r?\n/.test(rawFile)) {
      const parsed = matter(rawFile);
      data = (parsed.data ?? {}) as Record<string, unknown>;
      content = parsed.content;
    }

    const fallbackDate = `${year}-${month}-${day}`;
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

    posts.push({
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
      comments: data.comments !== false,
      robots: typeof data.robots === 'string' ? data.robots : undefined,
      summary: typeof data.summary === 'string' ? data.summary : undefined,
      frontmatter: data,
      rawContent: content,
    });
  }

  // 按日期降序排列（与 Jekyll site.posts 顺序一致）
  posts.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.relPath.localeCompare(a.relPath);
  });

  cachedPostMetas = posts;
  cachedPostMap = new Map(posts.map((p) => [p.relPath, p]));
  return posts;
}

export function getPostMap(sourceDir = process.cwd()): Map<string, PostMeta> {
  if (!cachedPostMap) getAllPostMetas(sourceDir);
  return cachedPostMap!;
}

export async function renderPost(
  meta: PostMeta,
  sourceDir = process.cwd()
): Promise<RenderedPost> {
  const existing = renderedCache.get(meta.relPath);
  if (existing) return existing;

  const promise = (async () => {
    const postMap = getPostMap(sourceDir);
    const rendered = await renderMarkdown(meta.rawContent, {
      isPost: meta.layout === 'post',
      enableSections: true,
      categories: meta.categories,
      dateSlash: meta.dateSlash,
      frontmatter: meta.frontmatter,
      postMap,
      sourceDir,
    });

    const revisionData = getPostRevisions(sourceDir, meta.filePath, {
      enabled: siteConfig.gitLog,
      maxCount: siteConfig.revision?.maxCount,
    });

    return {
      ...meta,
      html: rendered.html,
      tocHtml: rendered.tocHtml,
      excerpt: stripHtmlToExcerpt(rendered.html, 200),
      revisionData,
    };
  })();

  renderedCache.set(meta.relPath, promise);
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
