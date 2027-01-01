# AGENTS.md

> 本项目（design.jskyzero.com）的开发约定。已从 Jekyll + Ruby 迁移至 **Astro + TypeScript** 纯 Node.js 架构，Windows 本地与 GitHub Actions（ubuntu-latest）工具链完全一致。

## 本地环境

- **Node.js 22+**（含 npm）。不再依赖 Ruby、Bundler 或 MSYS2。

## 常用命令（PowerShell / Bash，仓库根目录）

```powershell
npm ci                   # 安装依赖
npm run dev              # 本地开发预览（默认 http://localhost:4321）
npm run build            # 生产构建（输出到 dist/，自动排除设计源文件）
npm run preview          # 本地预览构建产物
npm run typecheck        # TypeScript 类型检查
npm run verify           # 插件与访问统计开关回归检查
npm run verify:dist      # 构建产物断链、缺失资产与结构完整性检查（build 后运行）
npm run images           # 响应式图片管线（Sharp -> WebP）
```

日常只改文字/样式用 `npm run dev` 即可；新增或替换 `assets/img` 下的图片后重跑 `npm run images`。

## 目录约定

- 文章：`_posts/<分类>/YYYY-MM-DD-<slug>.md`（保持原目录结构不变，以保留 `git log --follow` 历史）；首页与归档目录索引统一放于 `_posts/` 顶层（`_posts/index.md`、`_posts/collect.md`，使用相同的 `lists` frontmatter 格式，且 `_posts/index.md` 同时作为首页与左侧侧栏的唯一配置源）；草稿放 `_drafts/`、`_posts/TODO/` 或在 frontmatter 声明 `draft: true` / `published: false`（构建自动跳过）；外链跳转文章在 frontmatter 声明 `redirect_to: https://...`（列表与侧栏直接打开外链，文章自身保留 `noindex` 兼容重定向路由并自动移出 RSS/Sitemap）。
- 独立 Markdown 页面：`src/data/pages/`（`project.md`、`resume.md`）。
- 站点配置：`src/config.ts`（站点元信息、顶部导航、字体 CDN、Disqus、统计开关等）。
- 布局与组件：`src/layouts/`（含轻量重定向模板 `RedirectLayout.astro`）、`src/components/`、`src/pages/`（含 `robots.txt.ts`）。
- 客户端脚本：`src/scripts/`（Vite 统一打包为单个带哈希模块）。
- 样式：`src/styles/`（模块化纯 CSS + 轻量 `reset.css` + Design Tokens，入口为 `src/styles/main.css`）。
- 构建管线插件：`src/lib/`
  - `post-meta.ts`：轻量共享元数据与路由解析（供 `posts.ts` 与 `astro.config.mjs` 复用）。
  - `post-lists.ts`：首页、归档页与侧栏共用的文章分组解析与列表渲染（支持 `YYYY-MM-DD` / `YYYY-MM` 日期格式参数）。
  - `section-processor.ts`：Rehype 单源标题编号、`<section class="content-section">` 分节、PRO 徽章与内联/侧栏 TOC（忠于原文标题结构，不额外合成 `<h1>`）。
  - `responsive-images.ts`：Rehype 响应式 `<picture>` 注入（读取 `_data/responsive_images.json`）。
  - `git.ts`：GitHub 仓库自动探测与 `git log --follow` 修订历史（自动合并 `_data/legacy_git_log.json` 中的历史记录）。
  - `arb.ts`：`_data/ARB.csv` BOSS 表格渲染（含 HTML 转义与按 `sourceDir` 隔离缓存）。
  - `mermaid.ts`：构建期零 DOM 静态 Mermaid SVG 渲染（兼容历史分号与紧凑边标签语法，零客户端 JS 开销）。
  - `markdown-compat.ts`：历史 Liquid 标签与 Kramdown 表格/行内语法兼容预处理（含 CommonMark 嵌套代码围栏追踪）。
  - `markdown.ts`：Markdown（Remark/Rehype + Shiki Monokai 按需语言加载）、首图提取与纯净摘要生成。
- 静态资源集成：`src/integrations/site-assets.ts`（开发期直出 `assets/` 并与生产共用过滤规则、监听 `_data/` 热刷新；构建期仅拷贝被 `dist/` 实际引用且未被排除的资产，遇缺失或被排除引用直接中断构建，同时复制 `CNAME`）。
- 生成物不入库：`dist/`、`.astro/`、`node_modules/`、`assets/generated/img/`、`_data/responsive_images.json`。

## CI 与部署（GitHub Actions）

- `.github/workflows/deploy.yml`：使用官方 `actions/upload-pages-artifact` + `actions/deploy-pages` 直接部署到 GitHub Pages（不再维护 `gh-pages` 分支；仓库 Settings → Pages → Source 需选择 **GitHub Actions**）。
