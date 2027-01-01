# 设计者笔记（Designer Notes）

[![在线阅读](https://img.shields.io/badge/在线阅读-design.jskyzero.com-black)](https://design.jskyzero.com)
[![Deploy](https://github.com/act-wiki/designer-notes/actions/workflows/deploy.yml/badge.svg)](https://github.com/act-wiki/designer-notes/actions/workflows/deploy.yml)
![Last Commit](https://img.shields.io/github/last-commit/act-wiki/designer-notes)

> 想做游戏的初衷是『制造欢乐，传播感动』，这里收录了游戏设计、动作游戏分析、游戏 AI 与专题拆解相关笔记。

<img alt="设计者笔记预览" src="docs/preview.png" />

## 技术栈

基于 [Astro](https://astro.build/) + TypeScript + 模块化纯 CSS 构建，搭配 Shiki 代码高亮（按需加载）与 Sharp 响应式 WebP 图片管线。

## 本地开发

需要 **Node.js 22+**（含 npm）：

```bash
npm ci              # 安装依赖
npm run dev         # 本地开发预览（http://localhost:4321）
npm run images      # 生成/更新响应式 WebP 图片（增删改 assets/img 时执行）
npm run build       # 生产构建（输出至 dist/，自动排除设计源文件）
npm run typecheck   # 运行 TypeScript 类型检查
npm run verify      # 运行插件与配置回归检查
npm run verify:dist # 校验构建产物完整性（需先执行 npm run build）
```

## 目录结构

```text
_posts/
  index.md          # 首页内容与首页/侧栏文章分组配置（唯一真源）
  collect.md        # 零碎文章归档目录
  <分类>/           # 正式文章（YYYY-MM-DD-<slug>.md）
src/
  config.ts         # 站点元信息、顶部导航、评论与统计开关
  data/pages/       # 独立页面（project.md、resume.md）
  lib/              # Markdown 渲染、目录分节、响应式图片、Git 修订历史等管线
  scripts/          # 客户端交互脚本（由 Vite 统一打包）
  styles/           # 模块化极简主题纯 CSS 与轻量 reset
assets/             # 静态资源与文章配图（构建时仅拷贝实际引用资源）
```

## 部署

推送到 `main` 分支后，由 `.github/workflows/deploy.yml` 自动完成图片生成、构建并通过 GitHub Pages 部署上线。

## 许可协议

本站原创内容采用 [知识共享署名-非商业性使用-相同方式共享 4.0 国际许可协议（CC BY-NC-SA 4.0）](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans) 许可。

视觉设计最初衍生自 [jekyll-theme-console](https://github.com/b2a3e8/jekyll-theme-console)（[MIT License](https://opensource.org/licenses/MIT)）。
