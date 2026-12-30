import type { PostRef } from './markdown.ts';

export interface PostListGroup {
  text: string;
  posts: string[];
}

export interface ResolvedPostListGroup {
  text: string;
  items: PostRef[];
}

export type PostListDateFormat = 'YYYY-MM' | 'YYYY-MM-DD';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatPostListDate(
  ymd: string,
  format: PostListDateFormat = 'YYYY-MM'
): string {
  return format === 'YYYY-MM-DD' ? ymd : ymd.slice(0, 7);
}

export function parsePostListGroups(rawLists: unknown): PostListGroup[] {
  if (!Array.isArray(rawLists)) return [];
  const groups: PostListGroup[] = [];
  for (const item of rawLists) {
    if (!item || typeof item !== 'object') continue;
    const record = item as { text?: unknown; name?: unknown; posts?: unknown };
    const text =
      typeof record.text === 'string'
        ? record.text
        : typeof record.name === 'string'
          ? record.name
          : '';
    const posts = Array.isArray(record.posts)
      ? record.posts.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : [];
    if (text || posts.length > 0) {
      groups.push({ text, posts });
    }
  }
  return groups;
}

export function findMissingPostListPaths<T extends PostRef>(
  groups: PostListGroup[],
  postMap: Map<string, T>
): Array<{ group: string; relPath: string }> {
  const missing: Array<{ group: string; relPath: string }> = [];
  for (const group of groups) {
    for (const relPath of group.posts) {
      if (!postMap.has(relPath)) {
        missing.push({ group: group.text, relPath });
      }
    }
  }
  return missing;
}

export function resolvePostListGroups<T extends PostRef>(
  groups: PostListGroup[],
  postMap: Map<string, T>
): Array<{ text: string; items: T[] }> {
  return groups
    .map((group) => ({
      text: group.text,
      items: group.posts
        .map((relPath) => postMap.get(relPath))
        .filter((post): post is T => Boolean(post)),
    }))
    .filter((group) => group.items.length > 0);
}

export function renderPostListHtml(
  postPaths: string[],
  titleText: string,
  postMap: Map<string, PostRef>,
  dateFormat: PostListDateFormat = 'YYYY-MM'
): string {
  const items: string[] = [];
  for (const relPath of postPaths) {
    const post = postMap.get(relPath);
    if (!post) continue;
    const dateLabel = formatPostListDate(post.date, dateFormat);
    const star = post.pro ? '⭐️' : '';
    const href = post.redirectTo || post.url;
    const externalAttrs = post.redirectTo ? ' target="_blank" rel="noopener noreferrer"' : '';
    items.push(
      `    <li>\n      [${escapeHtml(dateLabel)}]&nbsp;<a href="${escapeHtml(href)}"${externalAttrs}>${escapeHtml(post.title)}</a>${star}\n    </li>`
    );
  }
  return `<div class="post-list-group">\n  <p class="post-list__title">${escapeHtml(titleText)}</p>\n  <ul class="post-list">\n${items.join('\n')}\n  </ul>\n</div>`;
}
