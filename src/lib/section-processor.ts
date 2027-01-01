import type { Element, ElementContent, Properties, Root, RootContent } from 'hast';
import { toString as hastToString } from 'hast-util-to-string';
import type { VFile } from 'vfile';

export interface TocEntry {
  level: number;
  id: string;
  text: string;
  num: string;
}

export interface SectionProcessorOptions {
  isPost: boolean;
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
    if (node.tagName === 'br') {
      out += '<br>';
      continue;
    }
    const href =
      typeof node.properties?.href === 'string'
        ? ` href="${escapeHtml(node.properties.href)}"`
        : '';
    const tocNum =
      typeof node.properties?.dataTocNum === 'string' && node.properties.dataTocNum
        ? ` data-toc-num="${escapeHtml(node.properties.dataTocNum)}"`
        : '';
    out += `<${node.tagName}${href}${tocNum}>${serializeTocAst(node.children)}</${node.tagName}>`;
  }
  return out;
}

function buildLinkChildren(text: string, splitSlash: boolean): ElementContent[] {
  if (!splitSlash || !text.includes('/')) {
    return [{ type: 'text', value: text }];
  }
  const children: ElementContent[] = [];
  const parts = text.split('/');
  parts.forEach((part, idx) => {
    const trimmed = part.trim();
    if (trimmed) {
      children.push({ type: 'text', value: trimmed });
    }
    if (idx !== parts.length - 1) {
      children.push({ type: 'element', tagName: 'br', properties: {}, children: [] });
    }
  });
  return children;
}

function buildTocAst(
  entries: TocEntry[],
  options: { splitRootSlash?: boolean } = {}
): Element[] {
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

    const shouldSplit = Boolean(options.splitRootSlash && e.level === 1 && !e.num && e.text.includes('/'));
    const linkProps: Properties = { href: `#${e.id}` };
    if (e.num) {
      linkProps.dataTocNum = e.num;
    }
    if (shouldSplit) {
      linkProps.ariaLabel = e.text;
    }

    targetUl.children.push({
      type: 'element',
      tagName: 'li',
      properties: {},
      children: [
        {
          type: 'element',
          tagName: 'a',
          properties: linkProps,
          children: buildLinkChildren(e.text, shouldSplit),
        },
      ],
    });
  }

  return [rootUl];
}

function buildTocHtml(entries: TocEntry[]): string {
  return serializeTocAst(buildTocAst(entries, { splitRootSlash: false }));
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
        children: buildTocAst(entries, { splitRootSlash: true }),
      },
    ],
  };
}

/**
 * 标题编号、分节与目录处理（忠于原文标题结构，不额外合成 <h1>）：
 * - 基于活跃层级栈对跳级标题（如无 h2 直接写 h3）自动压缩有效深度，消除 0.1. 断层序号；
 * - 为正文 h2-h5 与目录项同步注入同源编号（.heading-counter 与 a[data-toc-num]）；
 * - 将每个 h2-h6 标题及其后续内容包裹为 <section class="content-section">。
 */
export function rehypeSectionProcessor(options: SectionProcessorOptions) {
  return (tree: Root, file: VFile) => {
    const bodyNodes = [...tree.children];
    const hasHeading = bodyNodes.some((n) => isHeading(n));
    const hasH1 = bodyNodes.some((n) => isHeading(n) && headingLevel(n) === 1);

    if (!hasHeading) {
      file.data.tocHtml = '';
      file.data.headings = [];
      return;
    }

    const toc: TocEntry[] = [];
    const searchableHeadings: string[] = [];
    const counters: Record<number, number> = { 2: 0, 3: 0, 4: 0, 5: 0 };
    const levelStack: Array<{ rawLevel: number; depth: number }> = [];
    let seenH1Count = 0;

    // 第一遍：单源栈式编号 + 包裹 + 收集目录与可搜索小标题
    for (const node of bodyNodes) {
      if (!isHeading(node)) continue;
      const rawLevel = headingLevel(node);
      const text = hastToString(node).trim();
      const id = typeof node.properties?.id === 'string' ? node.properties.id : '';

      let num = '';
      if (rawLevel === 1) {
        seenH1Count += 1;
        levelStack.length = 0;
        levelStack.push({ rawLevel: 1, depth: 1 });
        // 多 H1 合集文档从第 2 个 H1 起开启新章计数；首个 H1 保留其上方前置导言 H2 的连续计数
        if (seenH1Count > 1) {
          counters[2] = counters[3] = counters[4] = counters[5] = 0;
        } else {
          counters[3] = counters[4] = counters[5] = 0;
        }
      } else {
        while (levelStack.length > 0 && levelStack[levelStack.length - 1].rawLevel >= rawLevel) {
          levelStack.pop();
        }
        const parentDepth = levelStack.length > 0 ? levelStack[levelStack.length - 1].depth : 1;
        const depth = Math.min(parentDepth + 1, 5);
        levelStack.push({ rawLevel, depth });

        counters[depth] = (counters[depth] ?? 0) + 1;
        for (let d = depth + 1; d <= 5; d++) {
          counters[d] = 0;
        }
        if (rawLevel <= 5) {
          const parts: number[] = [];
          for (let d = 2; d <= depth; d++) {
            parts.push(counters[d] || 1);
          }
          num = parts.join('.');
        }
      }

      wrapHeading(node, num ? `${num}.` : '');
      if (rawLevel >= 1 && rawLevel <= 4) {
        toc.push({
          level: rawLevel,
          id,
          text,
          num: rawLevel >= 2 && rawLevel <= 4 ? num : '',
        });
      }
      if (rawLevel >= 2 && rawLevel <= 4 && text) {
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
