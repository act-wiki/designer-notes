import type { Element, ElementContent, Properties, Root, RootContent } from 'hast';
import { toString as hastToString } from 'hast-util-to-string';
import type { VFile } from 'vfile';

export interface TocEntry {
  level: number;
  id: string;
  text: string;
}

export interface SectionProcessorOptions {
  isPost: boolean;
  title?: string;
  categories?: string[];
  date?: string; // YYYY/MM/DD
}

const HEADING_RE = /^h([1-6])$/;

function isHeading(node: RootContent): node is Element {
  return node.type === 'element' && HEADING_RE.test(node.tagName);
}

function headingLevel(node: Element): number {
  return Number(node.tagName[1]);
}

function isMoreComment(node: RootContent): boolean {
  return node.type === 'comment' && node.value.trim().toLowerCase() === 'more';
}

function slugifyHeadingId(text: string, usedIds: Set<string>): string {
  const base =
    text
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
      .replace(/\s+/g, '-') || 'post-title';

  let candidate = base;
  let counter = 1;
  while (usedIds.has(candidate)) {
    candidate = `${base}-${counter}`;
    counter += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

function collectExistingIds(nodes: RootContent[]): Set<string> {
  const ids = new Set<string>();
  const walk = (node: RootContent | ElementContent) => {
    if (node.type !== 'element') return;
    if (typeof node.properties?.id === 'string' && node.properties.id) {
      ids.add(node.properties.id);
    }
    for (const child of node.children) {
      walk(child);
    }
  };
  for (const node of nodes) {
    walk(node);
  }
  return ids;
}

function findSyntheticHeadingInsertIndex(bodyNodes: RootContent[], firstHeadingIndex: number): number {
  const limit = firstHeadingIndex >= 0 ? firstHeadingIndex : bodyNodes.length;
  for (let i = 0; i < limit; i++) {
    if (isMoreComment(bodyNodes[i])) {
      return i + 1;
    }
  }
  return firstHeadingIndex >= 0 ? firstHeadingIndex : 0;
}

function updateCounters(counters: Record<number, number>, level: number): void {
  switch (level) {
    case 1:
      counters[2] = counters[3] = counters[4] = counters[5] = 0;
      break;
    case 2:
      counters[2] = (counters[2] ?? 0) + 1;
      counters[3] = counters[4] = counters[5] = 0;
      break;
    case 3:
      counters[3] = (counters[3] ?? 0) + 1;
      counters[4] = counters[5] = 0;
      break;
    case 4:
      counters[4] = (counters[4] ?? 0) + 1;
      counters[5] = 0;
      break;
    case 5:
      counters[5] = (counters[5] ?? 0) + 1;
      break;
  }
}

function headingNumber(level: number, counters: Record<number, number>): string {
  switch (level) {
    case 2:
      return `${counters[2]}.`;
    case 3:
      return `${counters[2]}.${counters[3]}.`;
    case 4:
      return `${counters[2]}.${counters[3]}.${counters[4]}.`;
    case 5:
      return `${counters[2]}.${counters[3]}.${counters[4]}.${counters[5]}.`;
    default:
      return '';
  }
}

function wrapHeading(node: Element, number: string): void {
  const originalChildren = [...node.children];
  const wrapped: ElementContent[] = [];

  if (number) {
    wrapped.push({
      type: 'element',
      tagName: 'span',
      properties: { className: ['heading-counter'] },
      children: [{ type: 'text', value: number }],
    });
  }

  wrapped.push({
    type: 'element',
    tagName: 'span',
    properties: { className: ['heading-label'] },
    children: originalChildren,
  });

  wrapped.push({
    type: 'element',
    tagName: 'span',
    properties: { className: ['svg-heading-rule'], ariaHidden: 'true' },
    children: [],
  });

  node.children = wrapped;
}

function buildShieldsBadgeUrl(label: string, message: string, color: string): string {
  const params = new URLSearchParams({
    label,
    message,
    color,
    style: 'flat',
  });
  return `https://img.shields.io/static/v1?${params.toString()}`;
}

function buildProElement(categories: string[], dateStr: string): Element {
  const imgs: Element[] = categories.filter(Boolean).map((c) => ({
    type: 'element',
    tagName: 'img',
    properties: {
      src: buildShieldsBadgeUrl('', c, 'blue'),
      alt: c,
      height: '20',
      decoding: 'async',
    },
    children: [],
  }));

  imgs.push({
    type: 'element',
    tagName: 'img',
    properties: {
      src: buildShieldsBadgeUrl('作者', 'jskyzero', 'brightgreen'),
      alt: '作者 jskyzero',
      height: '20',
      decoding: 'async',
    },
    children: [],
  });

  if (dateStr) {
    imgs.push({
      type: 'element',
      tagName: 'img',
      properties: {
        src: buildShieldsBadgeUrl('日期', dateStr, 'brightgreen'),
        alt: `日期 ${dateStr}`,
        height: '20',
        decoding: 'async',
      },
      children: [],
    });
  }

  return {
    type: 'element',
    tagName: 'div',
    properties: { className: ['post-meta-badges'], id: 'pro' },
    children: imgs,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function serializeTocAst(nodes: ElementContent[]): string {
  let out = '';
  for (const node of nodes) {
    if (node.type === 'text') {
      out += escapeHtml(node.value);
      continue;
    }
    if (node.type !== 'element') continue;
    const href = typeof node.properties?.href === 'string' ? ` href="${escapeHtml(node.properties.href)}"` : '';
    out += `<${node.tagName}${href}>${serializeTocAst(node.children)}</${node.tagName}>`;
  }
  return out;
}

export function buildTocAst(entries: TocEntry[]): Element[] {
  if (entries.length === 0) return [];
  const rootUl: Element = { type: 'element', tagName: 'ul', properties: {}, children: [] };
  const stack: Array<{ level: number; ul: Element }> = [];

  for (const e of entries) {
    while (stack.length > 1 && stack[stack.length - 1].level > e.level) {
      stack.pop();
    }
    if (stack.length === 1 && stack[0].level > e.level) {
      stack[0].level = e.level;
    }

    let targetUl: Element;
    if (stack.length === 0) {
      targetUl = rootUl;
      stack.push({ level: e.level, ul: rootUl });
    } else if (stack[stack.length - 1].level < e.level) {
      const parentUl = stack[stack.length - 1].ul;
      const lastLi = parentUl.children[parentUl.children.length - 1] as Element | undefined;
      const newUl: Element = { type: 'element', tagName: 'ul', properties: {}, children: [] };
      if (lastLi && lastLi.type === 'element' && lastLi.tagName === 'li') {
        lastLi.children.push(newUl);
      } else {
        parentUl.children.push({
          type: 'element',
          tagName: 'li',
          properties: {},
          children: [newUl],
        });
      }
      targetUl = newUl;
      stack.push({ level: e.level, ul: newUl });
    } else {
      targetUl = stack[stack.length - 1].ul;
    }

    targetUl.children.push({
      type: 'element',
      tagName: 'li',
      properties: {},
      children: [
        {
          type: 'element',
          tagName: 'a',
          properties: { href: `#${e.id}` },
          children: [{ type: 'text', value: e.text }],
        },
      ],
    });
  }

  return [rootUl];
}

export function buildTocHtml(entries: TocEntry[]): string {
  return serializeTocAst(buildTocAst(entries));
}

function buildInlineTocElement(entries: TocEntry[], hidden = false): Element | null {
  if (entries.length === 0) return null;
  const properties: Properties = {
    className: ['inline-outline', 'toc-inline'],
    id: 'toc-inline',
  };
  if (hidden) properties.hidden = true;

  return {
    type: 'element',
    tagName: 'div',
    properties,
    children: [
      {
        type: 'element',
        tagName: 'nav',
        properties: { className: ['toc-nav'], ariaLabel: '本文目录' },
        children: buildTocAst(entries),
      },
    ],
  };
}

/**
 * 标题编号、分节与目录处理：
 * - 为 h2-h5 标题添加层级编号与装饰 span；
 * - 将每个 h2-h6 标题及其后续内容包裹为 <section class="content-section">；
 * - 无 h1 文档按 title 兜底合成 <h1>（保留导语在 h1 上方），未提供 title 时也在首个 section 前插入 #pro 与可见 #toc-inline；
 * - 零标题文章（如总集篇/归档页）若提供 title，仅合成 <h1> 与 #pro 徽章，不渲染空目录；
 * - 将侧栏目录 HTML 写入 file.data.tocHtml，h2-h4 标题数组写入 file.data.headings。
 */
export function rehypeSectionProcessor(options: SectionProcessorOptions) {
  return (tree: Root, file: VFile) => {
    const bodyNodes = [...tree.children];
    const firstHeadingIndex = bodyNodes.findIndex((n) => isHeading(n));
    const hasHeading = firstHeadingIndex !== -1;
    const hasH1 = bodyNodes.some((n) => isHeading(n) && headingLevel(n) === 1);
    const trimmedTitle = options.title?.trim() ?? '';

    if (!hasHeading) {
      file.data.tocHtml = '';
      file.data.headings = [];
      if (options.isPost && trimmedTitle) {
        const usedIds = collectExistingIds(bodyNodes);
        const h1Node: Element = {
          type: 'element',
          tagName: 'h1',
          properties: { id: slugifyHeadingId(trimmedTitle, usedIds) },
          children: [{ type: 'text', value: trimmedTitle }],
        };
        wrapHeading(h1Node, '');
        const insertAt = findSyntheticHeadingInsertIndex(bodyNodes, -1);
        bodyNodes.splice(insertAt, 0, h1Node, buildProElement(options.categories ?? [], options.date ?? ''));
        tree.children = bodyNodes;
      }
      return;
    }

    if (!hasH1 && trimmedTitle) {
      const usedIds = collectExistingIds(bodyNodes);
      const h1Node: Element = {
        type: 'element',
        tagName: 'h1',
        properties: { id: slugifyHeadingId(trimmedTitle, usedIds) },
        children: [{ type: 'text', value: trimmedTitle }],
      };
      const insertAt = findSyntheticHeadingInsertIndex(bodyNodes, firstHeadingIndex);
      bodyNodes.splice(insertAt, 0, h1Node);
    }

    const toc: TocEntry[] = [];
    const searchableHeadings: string[] = [];
    const counters: Record<number, number> = { 2: 0, 3: 0, 4: 0, 5: 0 };

    // 第一遍：编号 + 包裹 + 收集目录与可搜索小标题
    for (const node of bodyNodes) {
      if (!isHeading(node)) continue;
      const level = headingLevel(node);
      const text = hastToString(node).trim();
      const id = typeof node.properties?.id === 'string' ? node.properties.id : '';
      updateCounters(counters, level);
      wrapHeading(node, headingNumber(level, counters));
      if (level >= 1 && level <= 4) {
        toc.push({ level, id, text });
      }
      if (level >= 2 && level <= 4 && text) {
        searchableHeadings.push(text);
      }
    }

    // 第二遍：分节 + 插入 PRO 徽章与内联目录（metaInserted 统一防重）
    const output: RootContent[] = [];
    let current: { heading: Element; nodes: ElementContent[] } | null = null;
    let metaInserted = false;
    let sectionCount = 0;

    const flush = () => {
      if (!current) return;
      if (sectionCount > 0) {
        output.push({
          type: 'element',
          tagName: 'div',
          properties: { className: ['content-section-separator'], ariaHidden: 'true' },
          children: [],
        });
      }
      output.push({
        type: 'element',
        tagName: 'section',
        properties: { className: ['content-section'] },
        children: [
          {
            type: 'element',
            tagName: 'div',
            properties: { className: ['content-section-frame'], ariaHidden: 'true' },
            children: [],
          },
          current.heading,
          ...current.nodes,
        ],
      });
      sectionCount += 1;
    };

    for (const node of bodyNodes) {
      if (isHeading(node)) {
        const level = headingLevel(node);
        if (level === 1) {
          flush();
          current = null;
          output.push(node);
          if (!metaInserted) {
            metaInserted = true;
            if (options.isPost) {
              output.push(buildProElement(options.categories ?? [], options.date ?? ''));
            }
            const inlineToc = buildInlineTocElement(toc, false);
            if (inlineToc) output.push(inlineToc);
          }
        } else {
          if (!hasH1 && !metaInserted) {
            metaInserted = true;
            if (options.isPost) {
              output.push(buildProElement(options.categories ?? [], options.date ?? ''));
            }
            const inlineToc = buildInlineTocElement(toc, false);
            if (inlineToc) output.push(inlineToc);
          }
          flush();
          current = { heading: node, nodes: [] };
        }
      } else if (current) {
        if (node.type !== 'doctype') {
          current.nodes.push(node);
        }
      } else {
        output.push(node);
      }
    }
    flush();

    tree.children = output;
    file.data.tocHtml = buildTocHtml(toc);
    file.data.headings = searchableHeadings;
  };
}
