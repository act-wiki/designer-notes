import type { AstroIntegration } from 'astro';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const EXCLUDED_EXTENSIONS = new Set(['.pptx', '.drawio', '.xmind', '.scss', '.bkp', '.dtmp']);
const EXCLUDED_DIRS = new Set(['draw.io']);

function shouldCopyAsset(relativePosix: string): boolean {
  const parts = relativePosix.split('/');
  if (parts.some((p) => EXCLUDED_DIRS.has(p))) return false;
  const ext = path.extname(relativePosix).toLowerCase();
  if (EXCLUDED_EXTENSIONS.has(ext)) return false;
  return true;
}

async function copyFilteredAssets(srcRoot: string, destRoot: string, relBase = ''): Promise<void> {
  if (!fs.existsSync(srcRoot)) return;
  const entries = await fsp.readdir(srcRoot, { withFileTypes: true });
  for (const entry of entries) {
    const relPosix = relBase ? `${relBase}/${entry.name}` : entry.name;
    const srcPath = path.join(srcRoot, entry.name);
    const destPath = path.join(destRoot, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      await copyFilteredAssets(srcPath, destPath, relPosix);
    } else if (entry.isFile()) {
      if (!shouldCopyAsset(relPosix)) continue;
      await fsp.mkdir(path.dirname(destPath), { recursive: true });
      await fsp.copyFile(srcPath, destPath);
    }
  }
}

/**
 * 原地复用仓库根目录下的 assets/ 与 CNAME：
 * - 开发期（astro dev）：通过 Vite 中间件直接提供 /assets/*，零拷贝启动；
 * - 构建期（astro build）：按生产过滤规则（排除 draw.io / *.pptx / *.drawio / *.xmind）复制到 dist/assets/，并复制 CNAME。
 */
export function siteAssets(): AstroIntegration {
  const rootDir = process.cwd();
  const assetsDir = path.join(rootDir, 'assets');
  const postsDir = path.join(rootDir, '_posts');
  const pagesDir = path.join(rootDir, 'src', 'data', 'pages');

  return {
    name: 'site-assets',
    hooks: {
      'astro:server:setup': ({ server }) => {
        // 监听 _posts/ 与 src/data/pages/ 中的 Markdown 变更，保存后自动触发开发预览刷新
        server.watcher.add([postsDir, pagesDir]);
        const onContentChange = (changedPath: string) => {
          if (!changedPath.toLowerCase().endsWith('.md')) return;
          const resolved = path.resolve(changedPath);
          const inPosts = resolved.startsWith(postsDir + path.sep);
          const inPages = resolved.startsWith(pagesDir + path.sep);
          if (inPosts || inPages) {
            const slugPagePath = path.join(rootDir, 'src', 'pages', '[...slug].astro');
            const mods = server.moduleGraph.getModulesByFile(slugPagePath);
            if (mods) {
              for (const mod of mods) {
                server.moduleGraph.invalidateModule(mod);
              }
            }
            server.ws.send({ type: 'full-reload' });
          }
        };
        server.watcher.on('change', onContentChange);
        server.watcher.on('add', onContentChange);
        server.watcher.on('unlink', onContentChange);

        server.middlewares.use((req, res, next) => {
          const urlPath = (req.url || '').split('?')[0];
          if (!urlPath.startsWith('/assets/')) return next();

          let decoded: string;
          try {
            decoded = decodeURIComponent(urlPath.slice('/assets/'.length));
          } catch {
            return next();
          }

          const fullPath = path.resolve(assetsDir, decoded);
          if (!fullPath.startsWith(assetsDir + path.sep) && fullPath !== assetsDir) {
            return next();
          }

          fs.stat(fullPath, (err, stat) => {
            if (err || !stat.isFile()) return next();
            const ext = path.extname(fullPath).toLowerCase();
            res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
            fs.createReadStream(fullPath).pipe(res);
          });
        });
      },

      'astro:build:done': async ({ dir, logger }) => {
        const outDir = fileURLToPath(dir);
        const destAssets = path.join(outDir, 'assets');
        await copyFilteredAssets(assetsDir, destAssets);

        const cnameSrc = path.join(rootDir, 'CNAME');
        if (fs.existsSync(cnameSrc)) {
          await fsp.copyFile(cnameSrc, path.join(outDir, 'CNAME'));
        }
        logger.info('Copied filtered assets/ and CNAME to dist/');
      },
    },
  };
}
