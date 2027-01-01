import type { AstroIntegration } from 'astro';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteConfig } from '../config.ts';
import { resetArbCache } from '../lib/arb.ts';
import { clearPostsCaches } from '../lib/posts.ts';
import { resetResponsiveImagesManifestCache } from '../lib/responsive-images.ts';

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
  '.lua': 'text/plain; charset=utf-8',
};

const EXCLUDED_EXTENSIONS = new Set([
  '.pptx',
  '.drawio',
  '.xmind',
  '.scss',
  '.bkp',
  '.dtmp',
  '.txt',
]);
const EXCLUDED_DIRS = new Set(['draw.io']);
// 仅扫描实际承载静态资源引用的 HTML 与 CSS，避免 search.json / feed.xml 纯文本摘要中的示例路径误触发构建中断
const SCAN_EXTENSIONS = new Set(['.html', '.css']);
const SITE_ORIGIN = siteConfig.url.replace(/\/+$/, '');
const ESCAPED_ORIGIN = SITE_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const IS_WIN = process.platform === 'win32';

function toPosix(filePath: string): string {
  return filePath.split(path.sep).join('/');
}

function isInsideDir(parentDir: string, candidatePath: string): boolean {
  const normParent = IS_WIN ? path.resolve(parentDir).toLowerCase() : path.resolve(parentDir);
  const normCandidate = IS_WIN
    ? path.resolve(candidatePath).toLowerCase()
    : path.resolve(candidatePath);
  const rel = path.relative(normParent, normCandidate);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function shouldCopyAsset(relativePosix: string): boolean {
  const parts = relativePosix.split('/');
  if (parts.some((p) => EXCLUDED_DIRS.has(p))) return false;
  const ext = path.extname(relativePosix).toLowerCase();
  if (EXCLUDED_EXTENSIONS.has(ext)) return false;
  return true;
}

function safeDecode(value: string): string {
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
}

async function walkFiles(dir: string, results: string[] = []): Promise<string[]> {
  if (!fs.existsSync(dir)) return results;
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkFiles(full, results);
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function normalizeAssetRef(rawUrl: string): string | null {
  let cleaned = rawUrl.trim().replace(/[?#].*$/, '');
  if (!cleaned) return null;
  if (cleaned.startsWith(SITE_ORIGIN + '/')) {
    cleaned = cleaned.slice(SITE_ORIGIN.length);
  }
  if (!cleaned.startsWith('/assets/')) return null;
  const decoded = safeDecode(cleaned.slice('/assets/'.length));
  if (!decoded || decoded.includes('\0') || decoded.split('/').includes('..')) return null;
  return decoded;
}

export function extractReferencedAssetsFromContent(content: string, ext: string): Set<string> {
  const refs = new Set<string>();
  const addRef = (raw: string) => {
    const norm = normalizeAssetRef(raw);
    if (norm) refs.add(norm);
  };

  if (ext === '.html') {
    const stripped = content.replace(/<!--[\s\S]*?-->/g, '');
    // src / href / content / poster / data-full-src 等属性
    const attrRe = new RegExp(
      `(?:src|href|poster|content|data-full-src)=["']((?:${ESCAPED_ORIGIN})?/assets/[^"'?#]+)`,
      'gi'
    );
    for (const m of stripped.matchAll(attrRe)) {
      addRef(m[1]);
    }
    // srcset 属性
    for (const m of stripped.matchAll(/srcset=["']([^"']+)["']/gi)) {
      for (const part of m[1].split(',')) {
        const candidate = part.trim().split(/\s+/)[0];
        if (candidate) addRef(candidate);
      }
    }
    // 内联 style url(...)
    const urlRe = new RegExp(`url\\(["']?((?:${ESCAPED_ORIGIN})?/assets/[^"')?#]+)`, 'gi');
    for (const m of stripped.matchAll(urlRe)) {
      addRef(m[1]);
    }
  } else if (ext === '.css') {
    const urlRe = new RegExp(`url\\(["']?((?:${ESCAPED_ORIGIN})?/assets/[^"')?#]+)`, 'gi');
    for (const m of content.matchAll(urlRe)) {
      addRef(m[1]);
    }
  }

  return refs;
}

async function copyWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      await worker(items[idx]);
    }
  });
  await Promise.all(runners);
}

/**
 * 原地复用仓库根目录下的 assets/ 与 CNAME：
 * - 开发期（astro dev）：通过 Vite 中间件直接提供 /assets/*，与生产复用同一过滤规则；
 * - 构建期（astro build）：仅拷贝 dist/ 实际引用且未被排除的资产，遇缺失/被排除引用直接报错中断构建。
 */
export function siteAssets(): AstroIntegration {
  const rootDir = process.cwd();
  const assetsDir = path.join(rootDir, 'assets');
  const postsDir = path.join(rootDir, '_posts');
  const pagesDir = path.join(rootDir, 'src', 'data', 'pages');
  const dataDir = path.join(rootDir, '_data');

  const hmrTargets = [
    path.join(rootDir, 'src', 'pages', '[...slug].astro'),
    path.join(rootDir, 'src', 'pages', 'index.astro'),
    path.join(rootDir, 'src', 'pages', 'project.astro'),
    path.join(rootDir, 'src', 'pages', 'Resume.astro'),
    path.join(rootDir, 'src', 'components', 'Sidebar.astro'),
    path.join(rootDir, 'src', 'pages', 'feed.xml.ts'),
    path.join(rootDir, 'src', 'pages', 'search.json.ts'),
  ];

  return {
    name: 'site-assets',
    hooks: {
      'astro:server:setup': ({ server }) => {
        server.watcher.add([postsDir, pagesDir, dataDir]);
        const invalidateAndReload = () => {
          clearPostsCaches(rootDir);
          for (const target of hmrTargets) {
            const mods = server.moduleGraph.getModulesByFile(target);
            if (mods) {
              for (const mod of mods) {
                server.moduleGraph.invalidateModule(mod);
              }
            }
          }
          server.ws.send({ type: 'full-reload' });
        };

        const onFileChange = (changedPath: string) => {
          const resolved = path.resolve(changedPath);
          const lower = resolved.toLowerCase();
          if (
            lower.endsWith('.md') &&
            (isInsideDir(postsDir, resolved) || isInsideDir(pagesDir, resolved))
          ) {
            invalidateAndReload();
            return;
          }
          if (isInsideDir(dataDir, resolved)) {
            const baseLower = path.basename(resolved).toLowerCase();
            if (baseLower === 'arb.csv') {
              resetArbCache(rootDir);
            } else if (baseLower === 'responsive_images.json') {
              resetResponsiveImagesManifestCache(rootDir);
            }
            invalidateAndReload();
          }
        };
        server.watcher.on('change', onFileChange);
        server.watcher.on('add', onFileChange);
        server.watcher.on('unlink', onFileChange);

        server.middlewares.use((req, res, next) => {
          const urlPath = (req.url || '').split('?')[0];
          if (!urlPath.startsWith('/assets/')) return next();

          let decoded: string;
          try {
            decoded = decodeURIComponent(urlPath.slice('/assets/'.length));
          } catch {
            return next();
          }

          const relPosix = toPosix(decoded).replace(/^\/+/, '');
          if (!shouldCopyAsset(relPosix)) {
            return next();
          }

          const fullPath = path.resolve(assetsDir, relPosix);
          if (!isInsideDir(assetsDir, fullPath)) {
            return next();
          }

          fs.stat(fullPath, (err, stat) => {
            if (err || !stat.isFile()) return next();
            const ext = path.extname(fullPath).toLowerCase();
            res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
            res.setHeader('Content-Length', String(stat.size));
            const stream = fs.createReadStream(fullPath);
            stream.on('error', (streamErr) => {
              if (!res.headersSent) {
                res.statusCode = 500;
                res.end('Asset read error');
              } else {
                res.destroy(streamErr);
              }
            });
            stream.pipe(res);
          });
        });
      },

      'astro:build:done': async ({ dir, logger }) => {
        const outDir = fileURLToPath(dir);
        const destAssets = path.join(outDir, 'assets');
        const allOutFiles = await walkFiles(outDir);
        const referenced = new Set<string>();
        const missingOrBlocked: string[] = [];

        for (const filePath of allOutFiles) {
          const ext = path.extname(filePath).toLowerCase();
          if (!SCAN_EXTENSIONS.has(ext)) continue;
          const content = await fsp.readFile(filePath, 'utf8');
          for (const relPosix of extractReferencedAssetsFromContent(content, ext)) {
            referenced.add(relPosix);
          }
        }

        if (siteConfig.hits.enabled) {
          referenced.add('js/hits.js');
        }

        const toCopy: Array<{ src: string; dest: string; relPosix: string }> = [];
        for (const relPosix of Array.from(referenced).sort()) {
          if (!shouldCopyAsset(relPosix)) {
            missingOrBlocked.push(`excluded: /assets/${relPosix}`);
            continue;
          }
          const src = path.resolve(assetsDir, relPosix);
          if (!isInsideDir(assetsDir, src) || !fs.existsSync(src)) {
            missingOrBlocked.push(`missing: /assets/${relPosix}`);
            continue;
          }
          const stat = fs.statSync(src);
          if (!stat.isFile()) {
            missingOrBlocked.push(`not-a-file: /assets/${relPosix}`);
            continue;
          }
          toCopy.push({ src, dest: path.join(destAssets, relPosix), relPosix });
        }

        if (missingOrBlocked.length > 0) {
          throw new Error(
            `Found ${missingOrBlocked.length} missing or excluded asset reference(s):\n  - ${missingOrBlocked.join('\n  - ')}`
          );
        }

        await copyWithConcurrency(toCopy, 16, async ({ src, dest }) => {
          await fsp.mkdir(path.dirname(dest), { recursive: true });
          await fsp.copyFile(src, dest);
        });

        const cnameSrc = path.join(rootDir, 'CNAME');
        if (fs.existsSync(cnameSrc)) {
          await fsp.copyFile(cnameSrc, path.join(outDir, 'CNAME'));
        }
        logger.info(`Copied ${toCopy.length} referenced assets and CNAME to dist/`);
      },
    },
  };
}
