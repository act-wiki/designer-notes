import fs from 'node:fs';
import path from 'node:path';
import type { Element, Parent, Root } from 'hast';
import { visit, SKIP } from 'unist-util-visit';

export interface ResponsiveImageVariant {
  width: number;
  src: string;
}

export interface ResponsiveImageEntry {
  src?: string;
  width: number;
  height: number;
  webp: ResponsiveImageVariant[];
}

export type ResponsiveImagesManifest = Record<string, ResponsiveImageEntry>;

const EXCLUDED_PATHS = new Set(['/assets/img/logo.2.png', '/assets/img/CC.png']);
const manifestCache = new Map<string, ResponsiveImagesManifest>();

export function loadResponsiveImagesManifest(sourceDir = process.cwd()): ResponsiveImagesManifest {
  const key = path.resolve(sourceDir);
  if (manifestCache.has(key)) return manifestCache.get(key)!;

  const file = path.join(key, '_data', 'responsive_images.json');
  let data: ResponsiveImagesManifest = {};
  if (fs.existsSync(file)) {
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8')) as ResponsiveImagesManifest;
    } catch {
      data = {};
    }
  }
  manifestCache.set(key, data);
  return data;
}

export function resetResponsiveImagesManifestCache(sourceDir?: string): void {
  if (sourceDir) {
    manifestCache.delete(path.resolve(sourceDir));
  } else {
    manifestCache.clear();
  }
}

export interface RehypeResponsiveImagesOptions {
  sourceDir?: string;
  baseurl?: string;
}

function stripBaseurl(src: string, baseurl: string): string {
  if (!baseurl) return src;
  const escaped = baseurl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return src.replace(new RegExp(`^${escaped}/`), '/');
}

function safeDecodeURI(value: string): string {
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
}

export function rehypeResponsiveImages(options: RehypeResponsiveImagesOptions = {}) {
  const sourceDir = options.sourceDir ?? process.cwd();
  const baseurl = options.baseurl ?? '';

  return (tree: Root) => {
    const manifest = loadResponsiveImagesManifest(sourceDir);
    if (Object.keys(manifest).length === 0) return;

    let firstContentImage = true;

    visit(tree, 'element', (node: Element, index: number | undefined, parent: Parent | undefined) => {
      // 跳过已包裹在 <picture> 内的子树
      if (node.tagName === 'picture') {
        return SKIP;
      }
      if (node.tagName !== 'img' || !parent || index === undefined) return;

      const props = node.properties ?? (node.properties = {});
      const rawSrc = props.src;
      if (typeof rawSrc !== 'string' || !rawSrc) return;

      const srcPath = stripBaseurl(rawSrc, baseurl);
      const decodedSrcPath = safeDecodeURI(srcPath);
      if (EXCLUDED_PATHS.has(srcPath) || EXCLUDED_PATHS.has(decodedSrcPath)) return;

      const image = manifest[srcPath] ?? manifest[decodedSrcPath];
      if (!image || !Array.isArray(image.webp) || image.webp.length === 0) return;

      const srcset = image.webp
        .map((variant) => `${baseurl}${encodeURI(variant.src)} ${variant.width}w`)
        .join(', ');
      const sizes =
        typeof props.sizes === 'string' && props.sizes
          ? props.sizes
          : '(max-width: 640px) calc(100vw - 32px), 600px';

      if (props.width == null) props.width = String(image.width);
      if (props.height == null) props.height = String(image.height);
      if (props.loading == null) props.loading = firstContentImage ? 'eager' : 'lazy';
      if (props.decoding == null) props.decoding = 'async';
      if (props.fetchpriority == null && props.fetchPriority == null) {
        props.fetchpriority = firstContentImage ? 'high' : 'auto';
      }
      firstContentImage = false;

      const sourceEl: Element = {
        type: 'element',
        tagName: 'source',
        properties: {
          type: 'image/webp',
          srcset,
          sizes,
        },
        children: [],
      };

      const pictureEl: Element = {
        type: 'element',
        tagName: 'picture',
        properties: {},
        children: [sourceEl, node],
      };

      parent.children[index] = pictureEl;
      return SKIP;
    });
  };
}
