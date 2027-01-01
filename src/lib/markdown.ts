import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeRaw from 'rehype-raw';
import rehypeSlug from 'rehype-slug';
import rehypeStringify from 'rehype-stringify';
import rehypeShiki, { type RehypeShikiOptions } from '@shikijs/rehype';
import { visit } from 'unist-util-visit';
import type { Element, Root } from 'hast';
import { renderArbTable } from './arb.ts';
import {
  parsePostListGroups,
  renderPostListHtml,
  type PostListDateFormat,
} from './post-lists.ts';
import { rehypeResponsiveImages } from './responsive-images.ts';
import { rehypeSectionProcessor } from './section-processor.ts';
import { siteConfig } from '../config.ts';

export interface PostRef {
  relPath: string;
  title: string;
  url: string;
  date: string; // YYYY-MM-DD
  pro?: boolean;
  redirectTo?: string;
}

export interface RenderMarkdownOptions {
  isPost: boolean;
  enableSections?: boolean;
  title?: string;
  categories?: string[];
  dateSlash?: string; // YYYY/MM/DD
  frontmatter?: Record<string, unknown>;
  postMap?: Map<string, PostRef>;
  sourceDir?: string;
}

export interface RenderedMarkdown {
  html: string;
  tocHtml: string;
  headings: string[];
  hasMermaid: boolean;
}

const SHIKI_LANGS: NonNullable<RehypeShikiOptions['langs']> = [
  'lua',
  'csharp',
  'bash',
  'javascript',
  'typescript',
  'cpp',
  'c',
  'python',
  'json',
  'yaml',
  'html',
  'css',
  'markdown',
  'sql',
  'xml',
  'diff',
];

const inlineProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeRaw)
  .use(rehypeStringify, { allowDangerousHtml: true });

function renderInlineMarkdown(text: string): string {
  const rendered = String(inlineProcessor.processSync(text.trim())).trim();
  const unwrapped = rendered.match(/^<p>([\s\S]*)<\/p>$/);
  return unwrapped ? unwrapped[1] : rendered;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 解析表格行单元格，跳过反引号行内代码片段，且正确处理 \| 转义竖线。
 */
function parseTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  let inBacktick = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '\\' && i + 1 < trimmed.length && trimmed[i + 1] === '|' && !inBacktick) {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '`') {
      inBacktick = !inBacktick;
      current += ch;
      continue;
    }
    if (ch === '|' && !inBacktick) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function parseTableAlignments(separatorLine: string): Array<'left' | 'center' | 'right' | null> {
  return parseTableRow(separatorLine).map((cell) => {
    const trimmed = cell.trim();
    const left = trimmed.startsWith(':');
    const right = trimmed.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return null;
  });
}

function isSeparatorRow(line: string): boolean {
  return /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-*:?\s*\|?\s*$/.test(line) && line.includes('-');
}

function updateHtmlCommentState(line: string, inComment: boolean): boolean {
  let state = inComment;
  let pos = 0;
  while (pos < line.length) {
    if (!state) {
      const open = line.indexOf('<!--', pos);
      if (open === -1) break;
      state = true;
      pos = open + 4;
    } else {
      const close = line.indexOf('-->', pos);
      if (close === -1) break;
      state = false;
      pos = close + 3;
    }
  }
  return state;
}

function parseIalClasses(line: string): string[] | null {
  const m = line.trim().match(/^\{:\s*([^}]+)\}$/);
  if (!m) return null;
  const classes: string[] = [];
  for (const token of m[1].trim().split(/\s+/)) {
    if (token.startsWith('.')) classes.push(token.slice(1));
  }
  return classes.length > 0 ? classes : null;
}

function hasCodeBlockCandidate(markdown: string): boolean {
  return /(?:^|\n)(?: {0,3}(?:```|~~~)| {4}\S)|<pre\b/i.test(markdown);
}

/**
 * 兼容 Kramdown 风格含空格/括号的图片路径（例如 ![](/assets/img/skill/RandomInGameAI/1 (9).JPG)）：
 * CommonMark 要求含空格的目标必须用 <...> 包裹或做 URL 编码，否则 remark-parse 会退化为纯文本。
 */
function normalizeImageDestinationsInSegment(segment: string): string {
  let out = '';
  let i = 0;

  while (i < segment.length) {
    const bang = segment.indexOf('![', i);
    if (bang === -1) {
      out += segment.slice(i);
      break;
    }

    out += segment.slice(i, bang);

    const closeBracket = segment.indexOf(']', bang + 2);
    if (closeBracket === -1 || segment[closeBracket + 1] !== '(') {
      out += '![';
      i = bang + 2;
      continue;
    }

    let j = closeBracket + 2;
    let depth = 1;
    while (j < segment.length && depth > 0) {
      const ch = segment[j];
      if (ch === '\\' && j + 1 < segment.length) {
        j += 2;
        continue;
      }
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      j += 1;
    }

    if (depth !== 0) {
      out += '![';
      i = bang + 2;
      continue;
    }

    const alt = segment.slice(bang + 2, closeBracket);
    const trimmed = segment.slice(closeBracket + 2, j - 1).trim();
    const hasQuotedTitle = /\s+(?:"[^"]*"|'[^']*')\s*$/.test(trimmed);
    const alreadyBracketed = trimmed.startsWith('<') && trimmed.endsWith('>');

    if (
      !alreadyBracketed &&
      !hasQuotedTitle &&
      /\s/.test(trimmed) &&
      /^(?:\/|\.\.?\/|https?:\/\/)/i.test(trimmed)
    ) {
      out += `![${alt}](<${trimmed}>)`;
    } else {
      out += segment.slice(bang, j);
    }

    i = j;
  }

  return out;
}

/**
 * 兼容历史 Markdown 中的少量 Liquid 标签与 Kramdown 表格语法：
 * - {% mermaid %}...{% endmermaid %}
 * - {% include arb.html filter="..." %}
 * - {% for list in page.lists %} / {% include lists.html ... %}
 * - Kramdown 无表头表格（|--|--| 开头或无分隔行）及紧跟表格的 {: .class}
 */
function preprocessMarkdown(
  raw: string,
  options: RenderMarkdownOptions
): { markdown: string; hasMermaid: boolean } {
  const sourceDir = options.sourceDir ?? process.cwd();
  const fm = options.frontmatter ?? {};
  const postMap = options.postMap ?? new Map<string, PostRef>();
  let hasMermaid = false;

  let text = raw.replace(/\r\n/g, '\n');

  // 1. {% mermaid %}...{% endmermaid %}
  text = text.replace(
    /\{%-?\s*mermaid\s*-?%\}([\s\S]*?)\{%-?\s*endmermaid\s*-?%\}/g,
    (_m, body: string) => {
      hasMermaid = true;
      const escaped = body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return `\n<div class="mermaid">${escaped}</div>\n`;
    }
  );

  // 2. {% include arb.html filter = "..." %}
  text = text.replace(
    /\{%-?\s*include\s+arb\.html\s+filter\s*=\s*['"]([^'"]+)['"]\s*-?%\}/g,
    (_m, filter: string) => `\n${renderArbTable(filter, sourceDir)}\n`
  );

  // 3. {% for list in page.lists %} ... {% include lists.html ... %} ... {% endfor %}
  text = text.replace(
    /\{%-?\s*for\s+list\s+in\s+page\.lists\s*-?%\}([\s\S]*?)\{%-?\s*endfor\s*-?%\}/g,
    (_m, loopBody: string) => {
      const fmtMatch = loopBody.match(/date_format\s*=\s*['"]([^'"]+)['"]/);
      const dateFormat: PostListDateFormat =
        fmtMatch?.[1] === 'YYYY-MM-DD' ? 'YYYY-MM-DD' : 'YYYY-MM';
      const lists = parsePostListGroups(fm.lists);
      return lists
        .map((item) => renderPostListHtml(item.posts, item.text, postMap, dateFormat))
        .join('\n\n');
    }
  );

  // 4. {% include lists.html posts=page.<field> text="..." [date_format="..."] %}
  text = text.replace(
    /\{%-?\s*include\s+lists\.html\s+posts=page\.([A-Za-z0-9_]+)\s+text=['"]([^'"]+)['"](?:\s+date_format=['"]([^'"]+)['"])?\s*-?%\}/g,
    (_m, field: string, titleText: string, rawFormat?: string) => {
      const arr = Array.isArray(fm[field]) ? (fm[field] as string[]) : [];
      const dateFormat: PostListDateFormat =
        rawFormat === 'YYYY-MM-DD' ? 'YYYY-MM-DD' : 'YYYY-MM';
      return renderPostListHtml(arr, titleText, postMap, dateFormat);
    }
  );

  // 5. 兼容 Kramdown 风格的中文标点相邻 **加粗** 与含空格/括号的图片路径
  {
    const compatLines = text.split('\n');
    let compatFence = false;
    let compatHtmlComment = false;
    text = compatLines
      .map((line) => {
        if (!compatHtmlComment && /^\s*```/.test(line)) {
          compatFence = !compatFence;
          return line;
        }
        if (compatFence) return line;
        const wasInComment = compatHtmlComment;
        compatHtmlComment = updateHtmlCommentState(line, compatHtmlComment);
        if (wasInComment || compatHtmlComment) return line;
        const needsBold = line.includes('**');
        const needsImage = line.includes('![');
        if (!needsBold && !needsImage) return line;
        const segments = line.split(/(`[^`]*`)/g);
        return segments
          .map((seg, idx) => {
            if (idx % 2 === 1) return seg;
            let next = needsImage ? normalizeImageDestinationsInSegment(seg) : seg;
            if (needsBold) {
              next = next.replace(
                /\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*/g,
                (full, inner: string, offset: number, str: string) => {
                  const before = offset > 0 ? str[offset - 1] : '';
                  const after = offset + full.length < str.length ? str[offset + full.length] : '';
                  const firstInner = inner[0] ?? '';
                  const lastInner = inner[inner.length - 1] ?? '';
                  const isPunc = (ch: string) => /[\p{P}\p{S}]/u.test(ch);
                  const isNonSpaceNonPunc = (ch: string) => Boolean(ch) && !/\s/.test(ch) && !isPunc(ch);
                  const failsOpen = isPunc(firstInner) && isNonSpaceNonPunc(before);
                  const failsClose = isPunc(lastInner) && isNonSpaceNonPunc(after);
                  if (!failsOpen && !failsClose) return full;
                  return `<strong>${renderInlineMarkdown(inner)}</strong>`;
                }
              );
            }
            return next;
          })
          .join('');
      })
      .join('\n');
  }

  // 6. Kramdown 无表头表格与 {: .class}
  const lines = text.split('\n');
  const outLines: string[] = [];
  let inFence = false;
  let inHtmlComment = false;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!inHtmlComment && /^\s*```/.test(line)) {
      inFence = !inFence;
      outLines.push(line);
      i += 1;
      continue;
    }

    if (!inFence) {
      const wasInComment = inHtmlComment;
      inHtmlComment = updateHtmlCommentState(line, inHtmlComment);
      if (wasInComment || inHtmlComment) {
        outLines.push(line);
        i += 1;
        continue;
      }
    }

    if (!inFence && /^\s*\|/.test(line)) {
      const blockStart = i;
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        i += 1;
      }
      const block = lines.slice(blockStart, i);

      let ialClasses: string[] | null = null;
      if (i < lines.length) {
        ialClasses = parseIalClasses(lines[i]);
        if (ialClasses) {
          i += 1;
        }
      }

      const isStandardGfm =
        block.length >= 2 && !isSeparatorRow(block[0]) && isSeparatorRow(block[1]);

      if (isStandardGfm && !ialClasses) {
        outLines.push(...block);
      } else if (isStandardGfm && ialClasses) {
        const headers = parseTableRow(block[0]);
        const alignments = parseTableAlignments(block[1]);
        const bodyRows = block.slice(2).map(parseTableRow);
        const classAttr = ` class="${escapeHtml(ialClasses.join(' '))}"`;
        const alignAttr = (idx: number) =>
          alignments[idx] ? ` style="text-align:${alignments[idx]}"` : '';
        const thead = `<thead><tr>${headers
          .map((c, idx) => `<th${alignAttr(idx)}>${renderInlineMarkdown(c)}</th>`)
          .join('')}</tr></thead>`;
        const tbody = `<tbody>\n${bodyRows
          .map(
            (r) =>
              `<tr>${r
                .map((c, idx) => `<td${alignAttr(idx)}>${renderInlineMarkdown(c)}</td>`)
                .join('')}</tr>`
          )
          .join('\n')}\n</tbody>`;
        outLines.push(`<table${classAttr}>\n${thead}\n${tbody}\n</table>`);
      } else {
        const dataLines = block.filter((l, idx) => !(idx === 0 && isSeparatorRow(l)));
        const classAttr = ialClasses ? ` class="${escapeHtml(ialClasses.join(' '))}"` : '';
        const tbody = dataLines
          .map((l) => {
            const cells = parseTableRow(l);
            return `<tr>${cells.map((c) => `<td>${renderInlineMarkdown(c)}</td>`).join('')}</tr>`;
          })
          .join('\n');
        outLines.push(`<table${classAttr}>\n<tbody>\n${tbody}\n</tbody>\n</table>`);
      }
      continue;
    }

    outLines.push(line);
    i += 1;
  }

  return { markdown: outLines.join('\n'), hasMermaid };
}

/**
 * 统一小写化代码语言标识并映射别名，避免 Bash/C#/C++ 等标识导致 Shiki 回退或不一致。
 */
function rehypeNormalizeCodeLangs() {
  return (tree: Root) => {
    visit(tree, 'element', (node: Element) => {
      if (node.tagName !== 'code' || !Array.isArray(node.properties?.className)) return;
      const classes = node.properties.className as string[];
      node.properties.className = classes.map((cls) => {
        if (typeof cls !== 'string' || !cls.startsWith('language-')) return cls;
        const lang = cls.slice('language-'.length).toLowerCase();
        if (lang === 'c++') return 'language-cpp';
        if (lang === 'c#') return 'language-csharp';
        if (lang === 'sh' || lang === 'shell') return 'language-bash';
        if (lang === 'yml') return 'language-yaml';
        if (lang === 'js') return 'language-javascript';
        if (lang === 'ts') return 'language-typescript';
        if (lang === 'py') return 'language-python';
        return `language-${lang}`;
      });
    });
  };
}

/**
 * 将表格与代码块外包一层非滚动壳容器：
 * - .table-scroll：保证移动端宽表横向滚动时不破坏 <table> 语义与窄表 100% 宽度；
 * - .code-window：保证窗口圆点与右上角 [copy] 按钮固定在视窗角落，不随长代码行滚出视野。
 */
function rehypeWrapScrollContainers() {
  return (tree: Root) => {
    visit(tree, 'element', (node: Element, index, parent) => {
      if (index === undefined || !parent || !('children' in parent)) return;

      if (node.tagName === 'table') {
        const parentClasses =
          parent.type === 'element' && Array.isArray(parent.properties?.className)
            ? parent.properties.className
            : [];
        if (parentClasses.includes('table-scroll')) return;

        const wrapper: Element = {
          type: 'element',
          tagName: 'div',
          properties: { className: ['table-scroll'] },
          children: [node],
        };
        parent.children[index] = wrapper;
        return;
      }

      if (node.tagName === 'pre') {
        const classes = Array.isArray(node.properties?.className)
          ? node.properties.className.map(String)
          : [];
        if (classes.includes('git-log')) return;
        const parentClasses =
          parent.type === 'element' && Array.isArray(parent.properties?.className)
            ? parent.properties.className
            : [];
        if (parentClasses.includes('code-window') || parentClasses.includes('git-log-window')) return;

        const wrapper: Element = {
          type: 'element',
          tagName: 'div',
          properties: { className: ['code-window'] },
          children: [node],
        };
        parent.children[index] = wrapper;
      }
    });
  };
}

export async function renderMarkdown(
  raw: string,
  options: RenderMarkdownOptions
): Promise<RenderedMarkdown> {
  const { markdown, hasMermaid } = preprocessMarkdown(raw, options);
  const enableSections = options.enableSections ?? true;

  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSlug)
    .use(rehypeNormalizeCodeLangs);

  // 仅当正文含代码块时才加载精简语言集的 Shiki 高亮器，避免无代码文章与单测承受 200+ 语法开销
  if (hasCodeBlockCandidate(markdown)) {
    processor.use(rehypeShiki, {
      theme: 'monokai',
      langs: SHIKI_LANGS,
      fallbackLanguage: 'text',
      defaultLanguage: 'text',
    });
  }

  processor.use(rehypeWrapScrollContainers).use(rehypeResponsiveImages, {
    sourceDir: options.sourceDir ?? process.cwd(),
    baseurl: siteConfig.baseurl,
  });

  if (enableSections) {
    processor.use(rehypeSectionProcessor, {
      isPost: options.isPost,
      title: options.title,
      categories: options.categories ?? [],
      date: options.dateSlash ?? '',
    });
  }

  processor.use(rehypeStringify, { allowDangerousHtml: true });

  const file = await processor.process(markdown);
  let html = String(file);
  if (hasMermaid) {
    html = `<script src="/assets/js/mermaid.min.js" defer></script>\n${html}`;
  }

  return {
    html,
    tocHtml: typeof file.data.tocHtml === 'string' ? file.data.tocHtml : '',
    headings: Array.isArray(file.data.headings) ? (file.data.headings as string[]) : [],
    hasMermaid,
  };
}

export function stripHtmlToExcerpt(html: string, maxLength = 200): string {
  const text = html
    .replace(/<div class="post-meta-badges" id="pro">[\s\S]*?<\/div>/gi, ' ')
    .replace(/<div class="inline-outline toc-inline" id="toc-inline"[^>]*>[\s\S]*?<\/nav><\/div>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#38;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&#x26;/gi, '&')
    .replace(/&#x27;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();

  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 3)}...`;
}
