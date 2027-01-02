# 内容与路由规范

> 本规范受根目录[AGENTS.md](../../AGENTS.md)顶层约束管辖；冲突时以`AGENTS.md`为准。

## 文章源与URL规则

涉及模块：`src/lib/post-meta.ts`、`src/lib/posts.ts`、`src/pages/[...slug].astro`。

- 目录与命名：正式文章沿用`_posts/<分类>/YYYY-MM-DD-<slug>.md`原目录结构，以保持`git log --follow`历史连续。
- 无日期前缀例外：允许`_posts/`顶层无日期前缀文档（如`_posts/collect.md`），但须在frontmatter中显式声明`date`。
- 路由生成：默认URL为`/YYYY/MM/DD/<slug>/`；声明`permalink`时统一归一化首尾`/`。`routeSlug`剥离首尾`/`。
- 排序与缓存：`getAllPostMetas()`按`date`降序排列，同日按`relPath`降序排列。生产模式按`sourceDir`隔离缓存元数据与渲染结果（`rev=1`完整结果可复用至`rev=0`）；开发模式（`import.meta.env.DEV`）跳过缓存并从磁盘实时重读，避免`getStaticPaths`持有过期内容。

## 索引真源与列表渲染

涉及模块：`_posts/index.md`、`_posts/collect.md`、`src/lib/post-lists.ts`、`src/lib/posts.ts`。

- 唯一配置源：`_posts/index.md`的frontmatter `lists`同时作为首页内容分组与左侧侧栏导航的唯一配置源（`getHomeSections()`）。
- 归档共享格式：`_posts/collect.md`使用相同`lists`格式；解析支持`text`/`name`作为分组名。
- 日期与徽标：`renderPostListHtml()`支持`YYYY-MM-DD`与`YYYY-MM`（默认`YYYY-MM`），`pro: true`的文章在链接后追加`⭐️`。
- 完整性校验：`validateAllPostLists()`校验`_posts/index.md`与`_posts/collect.md`中的路径全部存在且未被草稿过滤。

## 草稿过滤与外链跳转

涉及模块：`src/lib/post-meta.ts`、`src/layouts/RedirectLayout.astro`、`src/pages/[...slug].astro`。

- 草稿/跳过规则：以下情况自动跳过构建：
  - 位于`_drafts/`或`_posts/TODO/`目录下；
  - frontmatter声明`layout: home`；
  - frontmatter声明`draft: true`或`published: false`。
- 外链识别：仅通过frontmatter `redirect_to`识别外链跳转，禁止扫描正文（避免代码块讨论`window.location.replace`时误触发）。
- 外链行为：
  - 列表与侧栏直接输出外链`href`，并附带`target="_blank" rel="noopener noreferrer"`；
  - `search.json`中的`url`直接指向外链，`headings`置空数组，`excerpt`固定为`外部链接 → <redirect_to>`；
  - 原站内路由保留兼容重定向页，使用轻量`RedirectLayout.astro`渲染（含`<meta http-equiv="refresh">`、可点击回退链接及`window.location.replace`），自动设置`robots: noindex, nofollow`、关闭评论，跳过章节分节与Git修订读取。

## 独立页面与特殊路由

涉及模块：`src/data/pages/`、`src/pages/`、`src/lib/posts.ts`。

- 独立Markdown页：`src/data/pages/project.md`（`/project/`）与`src/data/pages/resume.md`（`/Resume/`）通过`renderStandaloneMarkdownFile()`渲染，开启分节，支持`Disqus`评论（受frontmatter `comments`控制），不渲染空`GitLog`，JSON-LD固定为`WebPage`。
- 站外快捷跳转：`src/pages/github.astro`（`/github/`）与`src/pages/program.astro`（`/program/`）使用`RedirectLayout.astro`。
- 404页：`src/pages/404.astro`使用`layoutType="home"`、`robots="noindex"`、`isErrorPage={true}`（不输出`canonical`与JSON-LD），内嵌脚本将`/resume/`（不区分大小写且非`/Resume/`）重定向至`/Resume/`并保留`search`与`hash`。

## Git修订历史

涉及模块：`src/lib/git.ts`、`src/components/GitLog.astro`。

- 历史合并：读取`git log --follow`并与`_data/legacy_git_log.json`合并。若旧文章在重新初始化后被移动/重命名，按`git log --follow --diff-filter=A --name-only`追溯首次添加路径回查旧记录；存在旧记录时剔除`reinitCommit`并按日期+作者+提交信息去重。
- 摘要与折叠：`summary`（`createdAt`、`updatedAt`、`count`）基于完整合并历史计算。展示条数上限`maxCount`默认20（下限4）；超出时保留最近`maxCount - 3`条（默认17）、插入`omitted: true`的`...`占位行，再保留最早3条。
- 开关与空态：受`siteConfig.gitLog`与环境变量`NO_REVISION=1`控制；无修订记录时不渲染`.git-log-window`。
- 仓库探测：`detectGitHubRepo()`优先解析`remote.origin.url`中的GitHub `owner/repo`，当前工作区回退读取`GITHUB_REPOSITORY`环境变量（供页脚last-commit徽标使用）。

## SEO与索引边界

涉及模块：`src/config.ts`、`astro.config.mjs`、`src/components/Head.astro`、`src/pages/robots.txt.ts`、`src/pages/feed.xml.ts`、`src/pages/search.json.ts`。

- 站点与构建配置：`siteConfig`（`src/config.ts`）集中维护元信息、导航、字体CDN、Disqus、统计与`hits`开关。`astro.config.mjs`固定`trailingSlash: 'ignore'`与`build.format: 'directory'`。
- `og:image`优先级：frontmatter `image` > 正文首张内容图（排除`img.shields.io`、`/assets/img/CC.png`、`/assets/img/logo.2.png`）> `/assets/img/logo.2.png`。
- JSON-LD：`Head.astro`按页面类型输出结构化数据：首页`WebSite`、文章`BlogPosting`（含`datePublished`与源自Git最新修订日期的`dateModified`）、独立页`WebPage`、404跳过；序列化时将`<`转义为`\u003c`。
- Sitemap排除：`collectExcludedSitemapPaths()`排除`/github`、`/program`、`/404`、`/404.html`、全部`redirect_to`文章，以及`robots`含`noindex`的页面与文章（比对前执行`decodeURIComponent`以兼容中文slug）。
- `robots.txt`：允许`/`，禁止`/Resume/`、`/github/`、`/program/`，并声明`Sitemap: <siteConfig.url>/sitemap-index.xml`。
- RSS（`feed.xml`）：取最新20篇，排除`redirect_to`、`noindex`文章及`_posts/collect.md`。
- 搜索索引（`search.json`）：排除`noindex`文章；每条含`title`、`url`、`date`、`categories`、`headings`（h2–h4）与最长600字的纯净`excerpt`。
