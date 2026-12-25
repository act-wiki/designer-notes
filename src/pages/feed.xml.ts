import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { siteConfig } from '../config.ts';
import { getAllRenderedPosts } from '../lib/posts.ts';

export const GET: APIRoute = async (context) => {
  const posts = (await getAllRenderedPosts()).filter((post) => !post.redirectTo);
  return rss({
    title: siteConfig.title,
    description: siteConfig.description,
    site: context.site ?? siteConfig.url,
    items: posts.slice(0, 20).map((post) => ({
      title: post.title,
      pubDate: new Date(`${post.date}T00:00:00+08:00`),
      description: post.summary || post.excerpt,
      link: post.url,
      categories: post.categories,
    })),
    customData: `<language>${siteConfig.lang}</language>`,
  });
};
