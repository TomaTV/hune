export const dynamic = 'force-static';

import { siteUrl } from '../content/site';
import { releases } from '../content/roadmap';

export default function sitemap() {
  const lastModified = releases[0].date;
  return ['/', '/roadmap', '/changelog'].map((path) => ({ url: `${siteUrl}${path}`, lastModified }));
}
