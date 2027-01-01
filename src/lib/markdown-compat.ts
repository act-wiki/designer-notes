import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeRaw from 'rehype-raw';
import rehypeStringify from 'rehype-stringify';
import { renderArbTable } from './arb.ts';
import {
  parsePostListGroups,
  renderPostListHtml,
  type PostListDateFormat,
} from './post-lists.ts';
import type { PostRef, RenderMarkdownOptions } from './markdown.ts';

interface CodeFenceState {
  char: '`' | '~';
  length: number;
}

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
 * 遵循 CommonMark 规则追踪围栏代码块（同时支持 ``` 与 ~~~，以及 4+ 反引号嵌套代码块）。
 */
export function updateCodeFenceState(
  line: string,
  current: CodeFenceState | null
): { next: CodeFenceState | null; isFenceDelimiter: boolean } {
  if (!current) {
    const openMatch = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (!openMatch) return { next: null, isFenceDelimiter: false };
    const fence = openMatch[1];
    const rest = openMatch[2];
    const char = fence[0] as '`' | '~';
    // CommonMark：反引号围栏的 info string 不能再包含反引号（否则是单行行内代码如 ```foo```）
    if (char === '`' && rest.includes('`')) {
      return { next: null, isFenceDelimiter: false };
    }
    return { next: { char, length: fence.length }, isFenceDelimiter: true };
  }

  const closeMatch = line.match(/^\s*(`{3,}|~{3,})\s*$/);
  if (
    closeMatch &&
    closeMatch[1][0] === current.char &&
    closeMatch[1].length >= current.length
  ) {
    return { next: null, isFenceDelimiter: true };
  }
  return { next: current, isFenceDelimiter: false };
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

/**
 * 兼容 Kramdown 风格含空格/括号的图片路径（例如 ![](/assets/img/skill/RandomInGameAI/1 (9).JPG)）。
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
 * 兼容历史 Markdown 中的少量 Liquid 标签与 Kramdown 表格语法。
 */
export function preprocessMarkdown(
  raw: string,
  options: RenderMarkdownOptions
): { markdown: string; mermaidBlocks: string[] } {
  const sourceDir = options.sourceDir ?? process.cwd();
  const fm = options.frontmatter ?? {};
  const postMap = options.postMap ?? new Map<string, PostRef>();
  const mermaidBlocks: string[] = [];

  let text = raw.replace(/\r\n/g, '\n');

  // 1. {% mermaid %}...{% endmermaid %}
  text = text.replace(
    /\{%-?\s*mermaid\s*-?%\}([\s\S]*?)\{%-?\s*endmermaid\s*-?%\}/g,
    (_m, body: string) => {
      const idx = mermaidBlocks.length;
      mermaidBlocks.push(body.trim());
      const escaped = body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return `\n<div class="mermaid" data-mermaid-idx="${idx}">${escaped}</div>\n`;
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
    let compatFence: CodeFenceState | null = null;
    let compatHtmlComment = false;
    text = compatLines
      .map((line) => {
        if (!compatHtmlComment) {
          const fenceStep = updateCodeFenceState(line, compatFence);
          compatFence = fenceStep.next;
          if (fenceStep.isFenceDelimiter || compatFence) return line;
        }
        const wasInComment = compatHtmlComment;
        compatHtmlComment = updateHtmlCommentState(line, compatHtmlComment);
        if (wasInComment || compatHtmlComment) return line;
        const needsBold = line.includes('**');
        const needsImage = line.includes('![');
        if (!needsBold && !needsImage) return line;
        const segments = line.split(/(`+[^`]*`+)/g);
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
                  const isNonSpaceNonPunc = (ch: string) =>
                    Boolean(ch) && !/\s/.test(ch) && !isPunc(ch);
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
  let inFence: CodeFenceState | null = null;
  let inHtmlComment = false;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!inHtmlComment) {
      const fenceStep = updateCodeFenceState(line, inFence);
      inFence = fenceStep.next;
      if (fenceStep.isFenceDelimiter || inFence) {
        outLines.push(line);
        i += 1;
        continue;
      }
    }

    const wasInComment = inHtmlComment;
    inHtmlComment = updateHtmlCommentState(line, inHtmlComment);
    if (wasInComment || inHtmlComment) {
      outLines.push(line);
      i += 1;
      continue;
    }

    if (/^\s*\|/.test(line)) {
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

  return { markdown: outLines.join('\n'), mermaidBlocks };
}
