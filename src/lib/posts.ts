import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { siteConfig } from '../config.ts';
import { getPostRevisions, type PostRevisionData } from './git.ts';
import { renderMarkdown, stripHtmlToExcerpt } from './markdown.ts';
import {
  formatDateFromValue,
  normalizeCategories,
  normalizePermalink,
  readPostMetaFromFile,
  walkMarkdownFiles,
  type PostMeta,
} from './post-meta.ts';
import {
  findMissingPostListPaths,
  parsePostListGroups,
  resolvePostListGroups,
} from './post-lists.ts';

export type { PostMeta };

export interface RenderedPost extends PostMeta {
  html: string;
  tocHtml: string;
  headings: string[];
  excerpt: string;
  searchExcerpt: string;
  ogImage?: string;
  revisionData: PostRevisionData;
}

const postMetasCache = new Map<string, PostMeta[]>();
const postMapCache = new Map<string, Map<string, PostMeta>>();
const homeSectionsCache = new Map<string, Array<{ text: string; items: PostMeta[] }>>();
const renderedCache = new Map<string, Promise<RenderedPost>>();

function isDevMode(): boolean {
  return Boolean((import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV);
}

export function clearPostsCaches(sourceDir?: string): void {
  if (sourceDir) {
    const key = path.resolve(sourceDir);
    postMetasCache.delete(key);
    postMapCache.delete(key);
    homeSectionsCache.delete(key);
    for (const cacheKey of renderedCache.keys()) {
      if (cacheKey.startsWith(`${key}::`)) {
        renderedCache.delete(cacheKey);
      }
    }
  } else {
    postMetasCache.clear();
    postMapCache.clear();
    homeSectionsCache.clear();
    renderedCache.clear();
  }
}

export function getAllPostMetas(sourceDir = process.cwd()): PostMeta[] {
  const key = path.resolve(sourceDir);
  const useCache = !isDevMode();
  if (useCache && postMetasCache.has(key)) return postMetasCache.get(key)!;

  const postsDir = path.join(key, '_posts');
  const files = walkMarkdownFiles(postsDir);
  const posts: PostMeta[] = [];

  for (const filePath of files) {
    const meta = readPostMetaFromFile(filePath, key);
    if (meta) posts.push(meta);
  }

  // 按日期降序排列（与 Jekyll site.posts 顺序一致）
  posts.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.relPath.localeCompare(a.relPath);
  });

  if (useCache) {
    postMetasCache.set(key, posts);
    postMapCache.set(key, new Map(posts.map((p) => [p.relPath, p])));
  }
  return posts;
}

function getPostMap(sourceDir = process.cwd()): Map<string, PostMeta> {
  const key = path.resolve(sourceDir);
  if (isDevMode()) {
    const posts = getAllPostMetas(key);
    return new Map(posts.map((p) => [p.relPath, p]));
  }
  if (!postMapCache.has(key)) getAllPostMetas(key);
  return postMapCache.get(key)!;
}

/**
 * 从 _posts/index.md 的 frontmatter lists 解析首页与侧栏共用的文章分组导航。
 */
export function getHomeSections(
  sourceDir = process.cwd()
): Array<{ text: string; items: PostMeta[] }> {
  const key = path.resolve(sourceDir);
  const useCache = !isDevMode();
  if (useCache && homeSectionsCache.has(key)) return homeSectionsCache.get(key)!;

  const indexPath = path.join(key, '_posts', 'index.md');
  if (!fs.existsSync(indexPath)) {
    const empty: Array<{ text: string; items: PostMeta[] }> = [];
    if (useCache) homeSectionsCache.set(key, empty);
    return empty;
  }

  const parsed = matter(fs.readFileSync(indexPath, 'utf8'));
  const groups = parsePostListGroups(parsed.data?.lists);
  const resolved = resolvePostListGroups(groups, getPostMap(key));
  if (useCache) homeSectionsCache.set(key, resolved);
  return resolved;
}

/**
 * 校验 _posts/index.md 与 _posts/collect.md 中的文章路径是否全部存在且未被过滤。
 */
export function validateAllPostLists(
  sourceDir = process.cwd(),
  listFiles = ['_posts/index.md', '_posts/collect.md']
): Array<{ file: string; group: string; relPath: string }> {
  const key = path.resolve(sourceDir);
  const postMap = getPostMap(key);
  const missing: Array<{ file: string; group: string; relPath: string }> = [];
  for (const relFile of listFiles) {
    const fullPath = path.join(key, relFile);
    if (!fs.existsSync(fullPath)) continue;
    const parsed = matter(fs.readFileSync(fullPath, 'utf8'));
    const groups = parsePostListGroups(parsed.data?.lists);
    for (const item of findMissingPostListPaths(groups, postMap)) {
      missing.push({ file: relFile, ...item });
    }
  }
  return missing;
}

function resolveOgImage(frontmatter: Record<string, unknown>, firstImage?: string): string | undefined {
  if (typeof frontmatter.image === 'string' && frontmatter.image.trim()) {
    return frontmatter.image.trim();
  }
  return firstImage;
}

export async function renderPost(
  meta: PostMeta,
  sourceDir = process.cwd(),
  options: { includeRevisions?: boolean } = {}
): Promise<RenderedPost> {
  const key = path.resolve(sourceDir);
  const includeRevisions = options.includeRevisions ?? true;
  const useCache = !isDevMode();

  const fullKey = `${key}::${meta.relPath}::rev=1`;
  const noRevKey = `${key}::${meta.relPath}::rev=0`;

  if (useCache) {
    if (renderedCache.has(fullKey)) return renderedCache.get(fullKey)!;
    if (!includeRevisions && renderedCache.has(noRevKey)) return renderedCache.get(noRevKey)!;
  }

  const cacheKey = includeRevisions ? fullKey : noRevKey;
  const promise = (async () => {
    // 开发模式下从磁盘实时重读，避免 Astro getStaticPaths 缓存旧 frontmatter/正文
    const freshMeta = isDevMode()
      ? readPostMetaFromFile(meta.filePath, key) ?? meta
      : meta;
    const isRedirect = Boolean(freshMeta.redirectTo);
    const shouldIncludeRevisions = includeRevisions && !isRedirect;
    const postMap = getPostMap(key);
    const rendered = await renderMarkdown(freshMeta.rawContent, {
      isPost: freshMeta.layout === 'post',
      enableSections: !isRedirect,
      title: freshMeta.title,
      categories: freshMeta.categories,
      dateSlash: freshMeta.dateSlash,
      frontmatter: freshMeta.frontmatter,
      postMap,
      sourceDir: key,
    });

    const revisionData = shouldIncludeRevisions
      ? getPostRevisions(key, freshMeta.filePath, {
          enabled: siteConfig.gitLog,
          maxCount: siteConfig.revision?.maxCount,
        })
      : { revisions: null, summary: null };

    return {
      ...freshMeta,
      html: rendered.html,
      tocHtml: rendered.tocHtml,
      headings: rendered.headings,
      excerpt: stripHtmlToExcerpt(rendered.html, 200),
      searchExcerpt: stripHtmlToExcerpt(rendered.html, 600),
      ogImage: resolveOgImage(freshMeta.frontmatter, rendered.firstImage),
      revisionData,
    };
  })();

  if (useCache) {
    renderedCache.set(cacheKey, promise);
  }
  return promise;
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
  headings: string[];
  ogImage?: string;
  revisionData: PostRevisionData;
}

export async function renderStandaloneMarkdownFile(
  relFilePath: string,
  sourceDir = process.cwd()
): Promise<RenderedStandalonePage> {
  const key = path.resolve(sourceDir);
  const filePath = path.join(key, relFilePath);
  const rawFile = fs.readFileSync(filePath, 'utf8');
  const parsed = matter(rawFile);
  const data = (parsed.data ?? {}) as Record<string, unknown>;
  const layout =
    data.layout === 'home' ? 'home' : data.layout === 'post' ? 'post' : 'page';
  const dateYmd = data.date ? formatDateFromValue(data.date, '') : '';
  const dateSlash = dateYmd ? dateYmd.replace(/-/g, '/') : '';
  const categories = normalizeCategories(data.categories);
  const title = typeof data.title === 'string' ? data.title : '';
  const url =
    typeof data.permalink === 'string' && data.permalink.trim()
      ? normalizePermalink(data.permalink)
      : '/';

  const rendered = await renderMarkdown(parsed.content, {
    isPost: layout === 'post',
    enableSections: layout === 'post' || layout === 'page',
    title,
    categories,
    dateSlash,
    frontmatter: data,
    postMap: getPostMap(key),
    sourceDir: key,
  });

  return {
    title,
    url,
    layout,
    dateSlash,
    categories,
    comments: data.comments !== false,
    robots: typeof data.robots === 'string' ? data.robots : undefined,
    html: rendered.html,
    tocHtml: rendered.tocHtml,
    headings: rendered.headings,
    ogImage: resolveOgImage(data, rendered.firstImage),
    revisionData: { revisions: null, summary: null },
  };
}
