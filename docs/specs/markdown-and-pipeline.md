# Markdown渲染与构建管线规范

> 本规范受根目录[AGENTS.md](../../AGENTS.md)顶层约束管辖；冲突时以`AGENTS.md`为准。

## 历史语法兼容预处理

涉及模块：`src/lib/markdown-compat.ts`、`src/lib/arb.ts`。

- 换行与状态机：预处理前统一`\r\n`为`\n`。遵循CommonMark规则追踪围栏代码块（同时支持```` ``` ````、`~~~`及4+反引号嵌套围栏；反引号info string含反引号不视为开围栏）与HTML注释（`<!-- ... -->`），跳过其内部的所有兼容改写。
- Liquid标签兼容：
  - `{% mermaid %}...{% endmermaid %}`：提取源码至`mermaidBlocks`并替换为`<div class="mermaid" data-mermaid-idx="N">...</div>`占位节点；
  - `{% include arb.html filter="..." %}`：读取`_data/ARB.csv`按`game === filter`过滤，执行HTML转义与换行转`<br />`，标签转`img.shields.io/static/v1`（缺横杠分隔时回退`/badge/`），缓存按`sourceDir`隔离并在开发期跳过缓存；
  - `{% for list in page.lists %}`与`{% include lists.html posts=page.<field> text="..." [date_format="..."] %}`：统一复用`post-lists.ts`渲染，`date_format`仅区分`YYYY-MM-DD`与默认`YYYY-MM`。
- Kramdown语法兼容：
  - 图片路径：为含空格/括号的本地或HTTP(S)图片目标补全`<...>`（跳过行内代码、已有`<>`及带引号标题）；
  - 中文标点相邻加粗：仅当`**...**`首尾与标点/文字相邻导致CommonMark定界符失效时转为`<strong>...</strong>`；
  - 表格与IAL：无表头表格及后接`{: .class}`的GFM表格直接转为HTML `<table>`；解析单元格时跳过反引号内`|`并还原`\|`，保留GFM列对齐（`left`/`center`/`right`）。

## 标题编号、分节、PRO徽章与TOC

涉及模块：`src/lib/section-processor.ts`。

- 忠于原文结构：禁止为无`<h1>`文档额外合成`<h1>`；文档不含任何`h1`–`h6`时原样返回且`tocHtml`为空字符串。
- 单源栈式编号：维护活跃层级栈对跳级标题（如无`h2`直接写`h3`）压缩有效深度，消除`0.1.`断层序号。多`<h1>`合集文档从第2个`<h1>`起重置`h2`–`h5`计数，首个`<h1>`保留其上方前置导言`<h2>`的连续计数。
- 标题包裹与数据同步：`h1`–`h5`统一包裹`.heading-counter`（有编号时追加`.`）、`.heading-label`与`.svg-heading-rule`；`h1`–`h4`收集至TOC（`h2`–`h4`写入`a[data-toc-num]`不含尾点），`h2`–`h4`文本收集至`file.data.headings`，保证正文编号与目录编号严格同源。
- 分节：`h2`–`h6`及其后续节点包裹为`<section class="content-section">`，内含`.content-section-frame`，相邻分节间插入`.content-section-separator`。
- PRO徽章与内联TOC：仅在首个`<h1>`后插入一次（由`metaInserted`防重）：
  - `#pro`（`.post-meta-badges`）：仅`isPost`为真时生成，所有徽标统一使用`https://img.shields.io/static/v1?...&style=flat`并声明`height="20"`与`decoding="async"`，避免`/badge/`因日期斜杠或分类连字符404；
  - `#toc-inline`（`.inline-outline.toc-inline`）：含`/`的`<h1>`在构建期拆分为`<br>`换行并保留完整`aria-label`，右侧栏TOC保持单行根标题；
  - 无`<h1>`的文章或独立页跳过`#pro`与`#toc-inline`，但若含`h2`–`h6`则保留右侧栏TOC。

## 代码高亮、滚动壳、摘要与构建期Mermaid

涉及模块：`src/lib/markdown.ts`、`src/lib/mermaid.ts`。

- 语言归一化：小写化`language-*`类名，将`c++`/`c#`/`sh`/`shell`/`yml`/`js`/`ts`/`py`映射为Shiki标准名。
- 按需Shiki高亮：仅当正文含代码块候选（围栏、4空格缩进或`<pre`）时加载`@shikijs/rehype`，使用`monokai`主题与16种精简语言集（`lua`、`csharp`、`bash`、`javascript`、`typescript`、`cpp`、`c`、`python`、`json`、`yaml`、`html`、`css`、`markdown`、`sql`、`xml`、`diff`），`fallbackLanguage`与`defaultLanguage`均设为`text`。
- 非滚动壳容器：`<table>`外包`<div class="table-scroll">`，非`.git-log`的`<pre>`外包`<div class="code-window">`。
- 摘要提取：`stripHtmlToExcerpt()`剔除`#pro`、`#toc-inline`、`<h1>`、`.heading-counter`、`<svg>`、`<script>`、`<style>`与剩余标签并解码常见HTML实体。
- 静态Mermaid SVG：构建期通过`beautiful-mermaid`将占位`div`替换为内联`<svg>`；先移除行尾分号并将紧凑边标签`A --文字--> B`归一化为`A -->|文字| B`；后处理剥离`fonts.googleapis.com` `@import`、字体统一为`var(--base-font-family)`，并为同页多图SVG的`id`与`url(#...)`追加`-m<idx>`后缀防止重复ID。严禁回退为客户端`mermaid.min.js`。

## 响应式WebP与静态资产管线

涉及模块：`scripts/generate-responsive-images.ts`、`src/lib/responsive-images.ts`、`src/integrations/site-assets.ts`。

- 图片生成范围：调用`getPublishedMarkdownFiles()`并合并`src/components/`、`src/layouts/`、`src/pages/`下的`.astro`文件，剥离HTML注释后提取`/assets/img/`下的`.jpg`/`.jpeg`/`.png`引用；排除`/assets/img/logo.2.png`与`/assets/img/CC.png`。
- 变体与缓存：目标宽度为`[600, 1200]`（`quality: 82`，`withoutEnlargement: true`），输出至`assets/generated/img/`并写入`_data/responsive_images.json`；原图宽度大于1200px时额外产出原尺寸`fullSrc`供Lightbox放大。缓存键融合脚本源码、锁文件、参数、`sharp.versions`与源图字节的SHA-256；每次执行后清理清单外过期`.webp`与空目录。
- `<picture>`注入：`rehypeResponsiveImages`跳过已有`<picture>`子树与排除路径，为命中清单的`<img>`注入`<source type="image/webp" srcset sizes>`、原始`width`/`height`与`decoding="async"`；`src`指向`fullSrc`（或最大变体）并做`encodeURI`；正文首图设`loading="eager"`与`fetchpriority="high"`，其余设`lazy`/`auto`。
- `site-assets`集成：开发与生产共用排除规则——禁止发布`.pptx`、`.drawio`、`.xmind`、`.scss`、`.bkp`、`.dtmp`、`.txt`后缀及`draw.io`目录，并做目录越界校验：
  - 开发期：Vite中间件直出`/assets/*`，监听`_posts/`、`src/data/pages/`、`_data/`变动后清理对应缓存（`posts`、`arb`、`responsive-images`）并触发整页重载；
  - 生产期：仅扫描`dist/`下`.html`与`.css`（跳过`search.json`/`feed.xml`等纯文本摘要），提取`src`/`href`/`poster`/`content`/`data-full-src`/`srcset`与`url(...)`中的`/assets/...`引用（`siteConfig.hits.enabled`为真时补充`js/hits.js`）；按并发上限16拷贝实际引用资产与`CNAME`；遇缺失、非文件或被排除引用直接抛错中断构建。

## 验证门禁与CI约定

- `npm run typecheck`：全仓`tsc --noEmit`零错误。
- `npm run verify`：串联`verify:plugins`（Git修订与旧记录合并、响应式图片、标题分节回退、ARB转义、围栏嵌套、Mermaid SVG、空格括号图片路径、列表渲染、中文slug排除、`post-meta`缓存隔离及真实仓库索引完整性）与`verify:hits`（默认关闭与条件渲染门控）。
- `npm run verify:dist`（`build`后运行）：校验必需产物、`dist/`资产完整性、站内链接与同页/跨页锚点、零混合内容HTTP图片、零重复ID、JSON-LD可解析、正文编号与TOC `data-toc-num`单源一致且无`0.x`断层、Sitemap/RSS/`search.json`排除规则、4个重定向页模板与样式隔离、`dist/_astro/`单CSS单JS且无Tailwind残留。
- CI（`.github/workflows/deploy.yml`）：保留`fetch-depth: 0`；响应式图片缓存键包含`scripts/generate-responsive-images.ts`、`package.json`、`package-lock.json`与`assets/img/**/*`。
