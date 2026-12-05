# AGENTS.md

> 本项目（design.jskyzero.com）的开发约定。已从 Jekyll + Ruby 迁移至 **Astro + TypeScript** 纯 Node.js 架构，Windows 本地与 GitHub Actions（ubuntu-latest）工具链完全一致。

## 本地环境

- **Node.js 22+**（含 npm）。不再依赖 Ruby、Bundler 或 MSYS2。
- 访问 npmjs / GitHub 如需代理，可配置 `http://127.0.0.1:7890`。

## 常用命令（PowerShell / Bash，仓库根目录）

```powershell
npm ci                   # 安装依赖
npm run dev              # 本地开发预览（默认 http://localhost:4321）
npm run build            # 生产构建（输出到 dist/，自动排除设计源文件）
npm run preview          # 本地预览构建产物
npm run verify           # 插件、响应式图片与访问统计开关回归检查
npm run images           # 响应式图片管线（Sharp -> WebP）
```

日常只改文字/样式用 `npm run dev` 即可；新增或替换 `assets/img` 下的图片后重跑 `npm run images`。

## 目录约定

- 文章：`_posts/<分类>/YYYY-MM-DD-<slug>.md`（保持原目录结构不变，以保留 `git log --follow` 历史与 `gdc-trigger-dispatch.yml` 路径监控），草稿放 `_drafts/`。
- 独立 Markdown 页面：`src/data/pages/`（`project.md`、`resume.md`）。
- 站点配置：`src/config.ts`（首页与侧栏文章顺序、导航、字体 CDN、Disqus、统计开关等）。
- 布局与组件：`src/layouts/`、`src/components/`、`src/pages/`。
- 样式：`src/styles/`（Sass，入口为 `src/styles/main-light.scss`）。
- 构建管线插件：`src/lib/`
  - `section-processor.ts`：Rehype 标题编号、`<section class="content-section">` 分节、PRO 徽章与内联/侧栏 TOC。
  - `responsive-images.ts`：Rehype 响应式 `<picture>` 注入（读取 `_data/responsive_images.json`）。
  - `git.ts`：GitHub 仓库自动探测与 `git log --follow` 修订历史。
  - `arb.ts`：`_data/ARB.csv` BOSS 表格渲染。
  - `markdown.ts`：Markdown（Remark/Rehype + Shiki Monokai）及历史 Liquid/Kramdown 语法兼容层。
- 静态资源集成：`src/integrations/site-assets.ts`（开发期直出 `assets/`；构建期复制 `assets/` 到 `dist/assets/` 并排除 `assets/draw.io`、`*.pptx`、`*.drawio`、`*.xmind`，同时复制 `CNAME`）。
- 生成物不入库：`dist/`、`.astro/`、`node_modules/`、`assets/generated/img/`、`_data/responsive_images.json`。

## CI 与部署（GitHub Actions）

- `.github/workflows/deploy.yml`：使用官方 `actions/upload-pages-artifact` + `actions/deploy-pages` 直接部署到 GitHub Pages（不再维护 `gh-pages` 分支；仓库 Settings → Pages → Source 需选择 **GitHub Actions**）。
- `.github/workflows/sync.yml`：每日同步 Clarity 数据至 Gist（仅在原仓库运行）。
- `.github/workflows/gdc-trigger-dispatch.yml`：监听 `_posts/1.动作游戏分析/经典/2023-11-13-ACT_with_GDC.md` 变更并触发远程仓库构建。
