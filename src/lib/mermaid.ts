import { renderMermaidSVG } from 'beautiful-mermaid';

/**
 * 归一化早期 Mermaid 历史语法细节：
 * - 移除行尾可选分号（如 `graph LR;`、`A --> B;`）；
 * - 将紧凑边标签 `A --文字--> B` 转为标准 `A -->|文字| B`。
 */
export function normalizeMermaidSyntax(raw: string): string {
  return raw
    .trim()
    .replace(/;\s*$/gm, '')
    .replace(/(\S)\s+--([^-\n]+?)-->\s+(\S)/g, (_m, left: string, label: string, right: string) => {
      return `${left} -->|${label.trim()}| ${right}`;
    });
}

/**
 * 清理生成的内联 SVG：
 * - 剥离对 fonts.googleapis.com 的外部 @import，直接复用全站已加载的等宽字体变量；
 * - 为同一页面内多张 SVG 图表的 <marker id="..."> 添加唯一后缀，避免 HTML 重复 ID。
 */
function postProcessMermaidSvg(svg: string, diagramIndex: number): string {
  const suffix = `-m${diagramIndex}`;
  return svg
    .replace(/@import\s+url\(['"]https:\/\/fonts\.googleapis\.com\/[^'"]+['"]\);\s*/gi, '')
    .replace(/font-family:\s*'[^']*'[^;]*/g, 'font-family: var(--base-font-family)')
    .replace(/\sid="([^"]+)"/g, (_m, idVal: string) => ` id="${idVal}${suffix}"`)
    .replace(/url\(#([^)]+)\)/g, (_m, idVal: string) => `url(#${idVal}${suffix})`);
}

export function renderSingleMermaidSvg(rawCode: string, diagramIndex = 0): string {
  const normalized = normalizeMermaidSyntax(rawCode);
  const rawSvg = renderMermaidSVG(normalized, {
    bg: '#ffffff',
    fg: '#000000',
    line: '#333333',
    accent: '#000000',
    muted: '#444444',
    surface: '#fafafa',
    border: '#222222',
    font: 'JetBrains Mono',
    transparent: true,
  });
  return postProcessMermaidSvg(rawSvg, diagramIndex);
}

/**
 * 在构建期将预处理标记的 <div class="mermaid" data-mermaid-idx="N">...</div>
 * 替换为零客户端 JS、零外部字体请求、无重复 ID 的纯静态矢量 <svg>。
 */
export async function renderMermaidBlocksInHtml(
  html: string,
  mermaidBlocks: string[],
  _sourceDir?: string
): Promise<string> {
  if (mermaidBlocks.length === 0) return html;

  return html.replace(
    /<div class="mermaid" data-mermaid-idx="(\d+)">[\s\S]*?<\/div>/g,
    (full, rawIdx: string) => {
      const idx = Number(rawIdx);
      const source = mermaidBlocks[idx];
      if (typeof source !== 'string') return full;
      const svg = renderSingleMermaidSvg(source, idx);
      return `<div class="mermaid">${svg}</div>`;
    }
  );
}
