import type { MetadataRoute } from 'next';
import { indexable, siteUrl } from '@/config';

/**
 * Everything but the API may be crawled. Private pages (account, screenings, shop, quiz,
 * pen pages) carry a noindex tag instead: Google has to be able to read a page to see
 * that tag, and a robots.txt block alone can still leave the page in search results
 * ("Indexed, though blocked by robots.txt"). Demo builds stay out entirely.
 */
export default function robots(): MetadataRoute.Robots {
  if (!indexable()) return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/'] },
    sitemap: `${siteUrl()}/sitemap.xml`,
    host: siteUrl(),
  };
}
