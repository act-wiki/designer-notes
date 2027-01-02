# AGENTS.md

本项目（`design.jskyzero.com`）已从Jekyll + Ruby迁移至Astro + TypeScript纯Node.js架构，Windows本地与GitHub Actions（`ubuntu-latest`）工具链一致。本文件为仓库顶层开发约定入口。

## 设计目的（顶层约束，AI默认只读，调整前须经用户确认）

- 权威顺序：`AGENTS.md > docs/specs/*.md > Code`，冲突时上位优先；改动涉及约束时先更新规范再改代码。
- 核心目标：维护`design.jskyzero.com`静态游戏设计笔记站，以Astro + TypeScript + 模块化纯CSS保持极简等宽黑白阅读体验，确保Windows与GitHub Actions工具链一致，并完整保留历史URL与文章修订记录。
- Trade-offs：
  - 构建期静态化优先于客户端重依赖：Mermaid与Shiki高亮在构建期完成，客户端只产单个轻量交互包。
  - 兼容历史正文优先于批量改写旧文：通过预处理兼容既有Liquid/Kramdown语法，保持`_posts/`路径与`git log --follow`历史连续。
  - 精确按引用发布优先于全量拷贝：仅对已发布正文引用的图片生成WebP，构建仅拷贝实际引用的静态资产，遇缺失或排除资源直接中断构建。
- Non-Goals：不引入后端/CMS或React/Vue/Tailwind等重型框架；不做多主题或复杂动效；不把设计源文件与生成物纳入发布或仓库；访问统计（`hits`）默认关闭。

## 模块规范索引

具体技术与界面约束统一下沉至`docs/specs/*.md`（与`docs/`下参考资源如`docs/preview.png`隔离；阶段收尾时将临时纠偏沉淀至此）：

- [docs/specs/content-and-routing.md](docs/specs/content-and-routing.md)：内容源、索引真源、草稿/外链路由、Git修订历史合并与SEO/Sitemap/RSS/搜索索引边界。
- [docs/specs/markdown-and-pipeline.md](docs/specs/markdown-and-pipeline.md)：Markdown历史兼容预处理、标题单源编号与分节、构建期Mermaid SVG、Shiki高亮、响应式WebP与静态资产管线、验证门禁。
- [docs/specs/ui-and-interactions.md](docs/specs/ui-and-interactions.md)：等宽黑白视觉体系、1320px响应式三栏与抽屉布局、侧栏/TOC/搜索/Lightbox/Disqus交互与`hits`门控。

## 本地环境与常用命令

需要Node.js 22+（含npm），不再依赖Ruby、Bundler或MSYS2。以下命令在仓库根目录执行（PowerShell / Bash通用）：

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

日常只改文字/样式用`npm run dev`即可；新增或替换`assets/img`下的图片后重跑`npm run images`。

## 顶层目录职责

- `_posts/`：正式文章与索引配置（`index.md`、`collect.md`）；草稿放`_drafts/`或`_posts/TODO/`。
- `_data/`：站点结构化数据（`ARB.csv`、`legacy_git_log.json`及构建生成的`responsive_images.json`）。
- `assets/`：静态资源与文章配图（含`generated/img/`生成目录）。
- `src/`：Astro站点源码，包含`config.ts`、`data/pages/`、`integrations/`、`lib/`、`layouts/`、`components/`、`pages/`、`scripts/`与`styles/`。
- `scripts/`：响应式图片生成脚本与回归校验脚本（`verify-plugins.ts`、`verify-hits-toggle.ts`、`verify-dist.ts`）。
- `docs/`：`docs/specs/`存放模块规范，其他参考资源（如`preview.png`）置于外层。
- 生成物不入库：`dist/`、`.astro/`、`node_modules/`、`assets/generated/img/`、`_data/responsive_images.json`。

## CI与部署

- `.github/workflows/deploy.yml`：以`fetch-depth: 0`检出完整Git历史，缓存响应式WebP产物，依次执行`npm ci`、`npm run images`、`npm run typecheck`、`npm run verify`、`npm run build`、`npm run verify:hits && npm run verify:dist`，并通过官方`actions/upload-pages-artifact` + `actions/deploy-pages`直接部署至GitHub Pages（不再维护`gh-pages`分支；仓库Settings → Pages → Source需选择GitHub Actions）。
