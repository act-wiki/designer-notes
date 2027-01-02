# 界面与交互规范

> 本规范受根目录[AGENTS.md](../../AGENTS.md)顶层约束管辖；冲突时以`AGENTS.md`为准。

## 视觉体系与CSS架构

涉及模块：`src/styles/main.css`、`src/styles/tokens.css`、`src/components/Head.astro`、`src/layouts/RedirectLayout.astro`。

- 极简等宽黑白终端风：背景`#fff`、主色`#000`、虚线边框`dashed 1px rgba(0, 0, 0, 1)`，所有颜色、字体、尺寸集中定义在`tokens.css`自定义属性。
- 字体加载：主字体与代码字体栈为`"JetBrains Mono", "Sarasa Mono SC", monospace`。`Head.astro`预连接字体CDN并以`<link rel="stylesheet">`直接加载，避免`preload`异步挂载引发站内切页FOUT闪烁。
- 纯CSS模块化：入口`src/styles/main.css`声明`@layer base, components`并按顺序导入`reset.css`、`tokens.css`及各功能模块；禁止引入Tailwind。构建产物`dist/_astro/`须保持单CSS文件与单JS文件。
- 重定向模板隔离：`RedirectLayout.astro`内联样式必须限定在`body.redirect-page`作用域，防止全局样式泄漏到常规文章页。

## 响应式三栏布局、顶栏与抽屉

涉及模块：`src/layouts/BaseLayout.astro`、`src/components/Header.astro`、`src/scripts/header.ts`、`src/scripts/sidebar.ts`。

- 宽屏三栏断点：`1320px`（左侧栏`280px` + 正文最大宽度`600px` + 右侧TOC`440px`）；窄屏媒体查询统一为`(max-width: 1319px)`。
- 首页差异：`layoutType="home"`不渲染左侧文章目录、搜索框与阅读进度条；使用`BaseLayout`的页面均保留`.skip-link`跳至`#main-content`。
- 窄屏顶栏显隐（`header.ts`）：仅在窄屏且未打开抽屉时生效；页面位于顶栏高度内或上滑时显示，下滑超过阈值`6px`时添加`.header-hidden`隐藏；宽屏自动移除。
- 窄屏侧栏抽屉（`sidebar.ts`）：窄屏时将`#sidebar`与`.sidebar-overlay`移挂至`document.body`，规避Safari将`fixed`元素嵌在网格/内容层引发的层级问题；切回宽屏时放回原DOM注释锚点。同步维护`aria-expanded`、`aria-hidden`与`inert`；支持点击遮罩/链接关闭、`Esc`关闭与抽屉内`Tab`焦点循环。

## 左侧栏滚动恢复与站内搜索

涉及模块：`src/components/Sidebar.astro`、`src/scripts/sidebar.ts`、`src/scripts/search.ts`。

- 桌面滚动恢复：`sidebar.ts`在`pointerdown`与`pagehide`时将`sidebar.scrollTop`写入`sessionStorage['dn:sidebar-scroll']`；`Sidebar.astro`在宽屏首帧通过内联脚本同步恢复滚动位置，并在当前项`li.current`越出可视区时调用`scrollIntoView({ block: 'nearest' })`。
- 终端风站内搜索：`#search-input`（`grep...`）支持全局`/`快捷键聚焦，按需请求并校验`/search.json`。
  - 查询长度：含非ASCII字符（如中文）允许单字检索，纯ASCII至少2个字符；
  - 匹配与权重：空格分词执行多词AND匹配，权重为标题`100` > 小标题`40` > 分类`20` > 摘要`10`；
  - 展示：高亮命中词并生成匹配片段。

## 右侧栏TOC与内联TOC

涉及模块：`src/scripts/toc-sidebar.ts`、`src/scripts/post-format.ts`。

- 显隐联动：通过`IntersectionObserver`监听`#toc-inline`，内联目录离开视口时为`#toc-sidebar`添加`.visible`并解除`aria-hidden`/`inert`；无内联目录或不支持`IntersectionObserver`时直接显示右侧栏TOC。
- 自适应密度：默认`applyDensity(1)`，若溢出则试探最紧凑`applyDensity(0)`；可在区间内放下时通过6轮二分求取一屏完整展示的最大舒适间距（动态写入`--toc-font-size`、`--toc-line-height`及各类间距变量）；仅极端矮屏兜底启用`.toc-sidebar--overflowing`滚动，防止常规桌面视口抖动。监听`resize`、`ResizeObserver`与`document.fonts`就绪重算。
- 活跃标题追踪：结合视口顶部阈值（`clamp(96, 0.28 * viewportH, 180)`）与触底兜底计算当前章节，切换`.active`与`aria-current="location"`；仅在`.toc-sidebar--overflowing`状态下确保活跃项滚入可视区。点击目录或`hashchange`后锁定目标`800ms`，用户`wheel`或`touchstart`立即解锁。
- 内联TOC溢出提示（`post-format.ts`）：在横向溢出大于`4px`时动态切换`is-scrollable-left`与`is-scrollable-right`。

## 阅读增强、Lightbox、评论与统计开关

涉及模块：`src/scripts/enhance.ts`、`src/scripts/lightbox.ts`、`src/components/Disqus.astro`、`src/components/Footer.astro`、`src/components/Head.astro`。

- 阅读进度条：通过`requestAnimationFrame`节流更新`#reading-progress`的`transform: scaleX(...)`。
- 代码复制按钮：为`.site-main pre:not(.git-log)`（优先挂载到`.code-window`外框）注入`[copy]`按钮，复制成功/失败分别短时提示`[copied]`/`[failed]`。
- Lightbox预览：仅作用于正文内非`#pro`、非`.git-log-window`、非`<a>`内、非`img.shields.io`与`CC.png`的图片。对尚未滚入视口的`loading="lazy"`图片，优先提取`<picture><source srcset>`中最小变体作为渐进底图；支持上一张/下一张、`1:1`/`fit`缩放与拖拽、键盘控制、状态提示及弹窗关闭后的焦点归还。
- Disqus懒加载：通过`IntersectionObserver`（`rootMargin: '360px 0px'`）在评论区接近视口时加载`embed.js`（不支持时回退`load`事件），且仅在`hasComments`为真的页面输出Disqus域名`preconnect`。
- 统计与`hits`门控：Google Analytics与Microsoft Clarity仅在生产环境（`import.meta.env.PROD`）的`window.load`后异步注入。`siteConfig.hits.enabled`默认`false`；关闭时页脚不渲染`#hits-badge`与`/assets/js/hits.js`。
