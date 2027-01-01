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
import { preprocessMarkdown } from './markdown-compat.ts';
import { renderMermaidBlocksInHtml } from './mermaid.ts';
import { rehypeResponsiveImages } from './responsive-images.ts';
import { rehypeSectionProcessor } from './section-processor.ts';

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
  firstImage?: string;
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

function hasCodeBlockCandidate(markdown: string): boolean {
  return /(?:^|\n)(?: {0,3}(?:```|~~~)| {4}\S)|<pre\b/i.test(markdown);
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

export function extractFirstContentImage(html: string): string | undefined {
  for (const m of html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"[^>]*>/gi)) {
    const src = m[1].trim();
    if (!src) continue;
    if (src.includes('img.shields.io') || src.includes('/assets/img/CC.png') || src.includes('/assets/img/logo.2.png')) {
      continue;
    }
    return src;
  }
  return undefined;
}

export async function renderMarkdown(
  raw: string,
  options: RenderMarkdownOptions
): Promise<RenderedMarkdown> {
  const { markdown, mermaidBlocks } = preprocessMarkdown(raw, options);
  const hasMermaid = mermaidBlocks.length > 0;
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
  });

  if (enableSections) {
    processor.use(rehypeSectionProcessor, {
      isPost: options.isPost,
      categories: options.categories ?? [],
      date: options.dateSlash ?? '',
    });
  }

  processor.use(rehypeStringify, { allowDangerousHtml: true });

  const file = await processor.process(markdown);
  let html = String(file);
  if (hasMermaid) {
    html = await renderMermaidBlocksInHtml(html, mermaidBlocks, options.sourceDir ?? process.cwd());
  }

  return {
    html,
    tocHtml: typeof file.data.tocHtml === 'string' ? file.data.tocHtml : '',
    headings: Array.isArray(file.data.headings) ? (file.data.headings as string[]) : [],
    hasMermaid,
    firstImage: extractFirstContentImage(html),
  };
}

export function stripHtmlToExcerpt(html: string, maxLength = 200): string {
  const text = html
    .replace(/<div class="post-meta-badges" id="pro">[\s\S]*?<\/div>/gi, ' ')
    .replace(/<div class="inline-outline toc-inline" id="toc-inline"[^>]*>[\s\S]*?<\/nav><\/div>/gi, ' ')
    .replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi, ' ')
    .replace(/<span class="heading-counter">[\s\S]*?<\/span>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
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
