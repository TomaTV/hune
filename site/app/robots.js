import { siteUrl } from '../content/site';

export default function robots() {
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/fonts' },
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}
