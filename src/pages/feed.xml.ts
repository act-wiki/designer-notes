import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { siteConfig } from '../config.ts';
import { hasNoindexDirective } from '../lib/post-meta.ts';
import { getAllPostMetas, renderPost } from '../lib/posts.ts';

export const GET: APIRoute = async (context) => {
  const metas = getAllPostMetas()
    .filter(
      (post) =>
        !post.redirectTo &&
        !hasNoindexDirective(post.frontmatter) &&
        post.relPath !== '_posts/collect.md'
    )
    .slice(0, 20);
  const posts = await Promise.all(
    metas.map((meta) => renderPost(meta, process.cwd(), { includeRevisions: false }))
  );

  return rss({
    title: siteConfig.title,
    description: siteConfig.description,
    site: context.site ?? siteConfig.url,
    items: posts.map((post) => ({
      title: post.title,
      pubDate: new Date(`${post.date}T00:00:00+08:00`),
      description: post.summary || post.excerpt,
      link: post.url,
      categories: post.categories,
    })),
    customData: `<language>${siteConfig.lang}</language>`,
  });
};
