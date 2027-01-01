import type { APIRoute } from 'astro';
import { siteConfig } from '../config.ts';

export const GET: APIRoute = () => {
  const body = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /Resume/',
    'Disallow: /github/',
    'Disallow: /program/',
    '',
    `Sitemap: ${siteConfig.url}/sitemap-index.xml`,
    '',
  ].join('\n');

  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
};
