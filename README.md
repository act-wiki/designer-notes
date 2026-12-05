# Designer-Notes
<!-- 以下徽章依赖已被封禁的 jskyzero 仓库地址，无法自适应，暂时注释掉 -->
<!-- [![Deploy](https://github.com/jskyzero/design.jskyzero.com/actions/workflows/deploy.yml/badge.svg)](https://github.com/jskyzero/design.jskyzero.com/actions/workflows/deploy.yml) -->
<!-- ![GitHub last commit](https://img.shields.io/github/last-commit/jskyzero/design.jskyzero.com) -->
<!-- ![clarity sessions](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/jskyzero/2b7d19a42054b8eff6e4b9b228a80079/raw/clarity-stats.json) -->

<!-- jskyzero's notes about game designer. -->

<img alt="design jskyzero com_(iPad Mini)" src="https://github.com/user-attachments/assets/63868fa0-8475-42b7-a4c0-7ecb85009683" />

## Local Development

Powered by [Astro](https://astro.build/) + TypeScript.

Install Node.js dependencies:

```bash
npm ci
```

Generate responsive WebP images after adding or changing files under `assets/img`:

```bash
npm run images
```

Preview the site locally:

```bash
npm run dev
```

Daily text/style edits only need `npm run dev`. Run `npm run images` again when new images are added, existing images are replaced, or image references change.

Build for production (outputs to `dist/` and automatically excludes design source files like `assets/draw.io`, `*.pptx`, `*.drawio`, `*.xmind`):

```bash
npm run build
```

Run plugin and config regression checks:

```bash
npm run verify
```

Hits statistics are disabled by default. Set `hits.enabled: true` in `src/config.ts` to enable the badge. Failed or timed-out requests hide it; no cached count or unavailable badge is shown. When disabled, neither the badge nor its script is rendered.

Responsive image filenames include a hash of source bytes and the conversion pipeline (script, locked dependencies, Sharp versions and parameters). Unchanged images are reused regardless of checkout timestamps; obsolete generated WebP files are removed after generating the new manifest.

## Deployment

GitHub Actions (`.github/workflows/deploy.yml`) builds and deploys directly via the official `actions/deploy-pages` workflow (make sure GitHub repository **Settings → Pages → Source** is set to **GitHub Actions**).

## License

<a rel="license" href="http://creativecommons.org/licenses/by-nc-sa/4.0/"><img alt="Creative Commons License" style="border-width:0" src="https://i.creativecommons.org/l/by-nc-sa/4.0/80x15.png" /></a><br />This work is licensed under a <a rel="license" href="http://creativecommons.org/licenses/by-nc-sa/4.0/">Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License</a>.

The original theme forked from [jekyll-theme-console](https://github.com/b2a3e8/jekyll-theme-console) under [MIT License](https://opensource.org/licenses/MIT).
