import type { APIRoute } from 'astro';
import { getAllRenderedPosts } from '../lib/posts.ts';

export const GET: APIRoute = async () => {
  const posts = await getAllRenderedPosts();
  const payload = posts.map((post) => ({
    title: post.title,
    url: post.redirectTo || post.url,
    date: post.date,
    categories: post.categories,
    excerpt: post.redirectTo ? `外部链接 → ${post.redirectTo}` : post.excerpt,
  }));

  return new Response(JSON.stringify(payload), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
};
