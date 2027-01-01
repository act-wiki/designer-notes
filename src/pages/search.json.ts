import type { APIRoute } from 'astro';
import { hasNoindexDirective } from '../lib/post-meta.ts';
import { getAllPostMetas, renderPost } from '../lib/posts.ts';

export const GET: APIRoute = async () => {
  const metas = getAllPostMetas().filter((post) => !hasNoindexDirective(post.frontmatter));
  const posts = await Promise.all(
    metas.map((meta) => renderPost(meta, process.cwd(), { includeRevisions: false }))
  );
  const payload = posts.map((post) => ({
    title: post.title,
    url: post.redirectTo || post.url,
    date: post.date,
    categories: post.categories,
    headings: post.redirectTo ? [] : post.headings,
    excerpt: post.redirectTo ? `外部链接 → ${post.redirectTo}` : post.searchExcerpt,
  }));

  return new Response(JSON.stringify(payload), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
};
