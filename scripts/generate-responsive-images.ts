import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { getPublishedMarkdownFiles } from '../src/lib/post-meta.ts';
import {
  EXCLUDED_RESPONSIVE_IMAGE_PATHS,
  type ResponsiveImageEntry,
  type ResponsiveImagesManifest,
} from '../src/lib/responsive-images.ts';

interface CachedManifestEntry extends ResponsiveImageEntry {
  hash?: string;
}

const root = process.cwd();
const sourceDir = path.join(root, 'assets/img');
const outputDir = path.join(root, 'assets/generated/img');
const manifestPath = path.join(root, '_data/responsive_images.json');
// 对齐 600px 正文最大宽度（1x=600w, 2x=1200w），超 1200px 大图单独产出原尺寸 fullSrc 供 Lightbox 按需放大
const widths = [600, 1200];
const webpOptions = { quality: 82 };
const CONCURRENCY = 8;

const selfSourceNormalized = (await fs.readFile(fileURLToPath(import.meta.url), 'utf8')).replace(
  /\r\n/g,
  '\n'
);
const lockNormalized = (await fs.readFile(path.join(root, 'package-lock.json'), 'utf8')).replace(
  /\r\n/g,
  '\n'
);
const pipelineHash = createHash('sha256')
  .update(selfSourceNormalized)
  .update(lockNormalized)
  .update(JSON.stringify({ widths, webpOptions, versions: sharp.versions }))
  .digest('hex');

const sourceExtensions = new Set(['.jpg', '.jpeg', '.png']);

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function toPosix(filePath: string): string {
  return filePath.split(path.sep).join('/');
}

function publicPath(filePath: string): string {
  return '/' + toPosix(path.relative(root, filePath));
}

async function walkFilesWithExt(dir: string, extSet: Set<string>): Promise<string[]> {
  if (!(await pathExists(dir))) return [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFilesWithExt(fullPath, extSet)));
    } else if (extSet.has(path.extname(entry.name).toLowerCase())) {
      files.push(fullPath);
    }
  }
  return files;
}

async function collectPublishedContentFiles(): Promise<string[]> {
  const candidates = [...getPublishedMarkdownFiles(root)];
  const astroExt = new Set(['.astro']);
  candidates.push(...(await walkFilesWithExt(path.join(root, 'src', 'components'), astroExt)));
  candidates.push(...(await walkFilesWithExt(path.join(root, 'src', 'layouts'), astroExt)));
  candidates.push(...(await walkFilesWithExt(path.join(root, 'src', 'pages'), astroExt)));
  return candidates;
}

async function collectReferencedImages(): Promise<string[]> {
  const contentFiles = await collectPublishedContentFiles();
  const imagePaths = new Set<string>();

  for (const file of contentFiles) {
    const raw = await fs.readFile(file, 'utf8');
    // 剥离 HTML 注释，避免为已注释掉的历史图片生成无效 WebP
    const content = raw.replace(/<!--[\s\S]*?-->/g, '');
    const matches = content.matchAll(
      /\/assets\/img\/(?:[^"')>\r\n]|\([^)\r\n]*\))+?\.(?:jpe?g|png)/gi
    );
    for (const match of matches) {
      let src = match[0].replace(/[?#].*$/, '');
      try {
        src = decodeURI(src);
      } catch {
        // ignore malformed percent sequences
      }
      if (EXCLUDED_RESPONSIVE_IMAGE_PATHS.has(src)) continue;

      const fullPath = path.join(root, src.slice(1));
      if (
        (await pathExists(fullPath)) &&
        sourceExtensions.has(path.extname(fullPath).toLowerCase())
      ) {
        imagePaths.add(fullPath);
      }
    }
  }

  return Array.from(imagePaths);
}

function outputPathFor(sourcePath: string, width: number, hash: string): string {
  const relative = path.relative(sourceDir, sourcePath);
  const parsed = path.parse(relative);
  return path.join(outputDir, parsed.dir, `${parsed.base}-${hash}-${width}.webp`);
}

async function loadPreviousManifest(): Promise<Record<string, CachedManifestEntry>> {
  if (!(await pathExists(manifestPath))) return {};
  try {
    return JSON.parse(await fs.readFile(manifestPath, 'utf8')) as Record<
      string,
      CachedManifestEntry
    >;
  } catch {
    return {};
  }
}

async function ensureWebpVariant(
  source: Buffer,
  sourcePath: string,
  width: number,
  hash: string
): Promise<string> {
  const targetPath = outputPathFor(sourcePath, width, hash);
  if (!(await pathExists(targetPath))) {
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await sharp(source, { failOn: 'none' })
      .resize({ width, withoutEnlargement: true })
      .webp(webpOptions)
      .toFile(targetPath);
  }
  return publicPath(targetPath);
}

async function isCachedEntryIntact(entry: CachedManifestEntry): Promise<boolean> {
  if (!entry.width || !entry.height || !Array.isArray(entry.webp) || entry.webp.length === 0) {
    return false;
  }
  const allSrcs = [...entry.webp.map((v) => v.src)];
  if (entry.fullSrc) allSrcs.push(entry.fullSrc);
  for (const pub of allSrcs) {
    if (!(await pathExists(path.join(root, pub.slice(1))))) return false;
  }
  return true;
}

async function processImage(
  sourcePath: string,
  prevManifest: Record<string, CachedManifestEntry>
): Promise<CachedManifestEntry | null> {
  const pubSrc = publicPath(sourcePath);
  const source = await fs.readFile(sourcePath);
  const hash = createHash('sha256').update(pipelineHash).update(source).digest('hex');

  const prev = prevManifest[pubSrc];
  if (prev && prev.hash === hash && (await isCachedEntryIntact(prev))) {
    return prev;
  }

  const metadata = await sharp(source, { failOn: 'none' }).metadata();
  if (!metadata.width || !metadata.height) return null;

  const smallerWidths = widths.filter((w) => w < metadata.width);
  const responsiveWidths =
    metadata.width <= 1200
      ? [...smallerWidths, metadata.width]
      : widths.filter((w) => w <= metadata.width);

  const variants = [];
  for (const width of responsiveWidths) {
    const src = await ensureWebpVariant(source, sourcePath, width, hash);
    variants.push({ width, src });
  }
  variants.sort((a, b) => a.width - b.width);

  const fullSrc =
    metadata.width > 1200
      ? await ensureWebpVariant(source, sourcePath, metadata.width, hash)
      : variants[variants.length - 1].src;

  return {
    src: pubSrc,
    hash,
    width: metadata.width,
    height: metadata.height,
    fullSrc,
    webp: variants,
  };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx]);
    }
  });
  await Promise.all(runners);
  return results;
}

async function main() {
  await fs.mkdir(path.dirname(manifestPath), { recursive: true });
  await fs.mkdir(outputDir, { recursive: true });

  const prevManifest = await loadPreviousManifest();
  const files = (await collectReferencedImages()).sort();
  const processed = await mapWithConcurrency(files, CONCURRENCY, (file) =>
    processImage(file, prevManifest)
  );

  const manifest: Record<string, CachedManifestEntry> = {};
  for (const item of processed) {
    if (item && item.src && item.webp.length) {
      manifest[item.src] = item;
    }
  }

  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

  // 清理失效版本，避免恢复旧缓存后将过期图片一起发布
  const retained = new Set<string>();
  for (const item of Object.values(manifest as ResponsiveImagesManifest)) {
    for (const variant of item.webp) {
      retained.add(path.join(root, variant.src.slice(1)));
    }
    if (item.fullSrc) {
      retained.add(path.join(root, item.fullSrc.slice(1)));
    }
  }

  async function prune(dir: string): Promise<void> {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await prune(file);
        const remaining = await fs.readdir(file);
        if (remaining.length === 0) await fs.rmdir(file);
      } else if (entry.name.endsWith('.webp') && !retained.has(file)) {
        await fs.unlink(file);
      }
    }
  }

  await prune(outputDir);
  console.log(`Generated responsive image manifest for ${Object.keys(manifest).length} images.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
