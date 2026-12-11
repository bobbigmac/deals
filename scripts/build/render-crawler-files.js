import path from 'node:path';
import { writeText } from './files.js';

export function renderCrawlerFiles(distRoot) {
  writeText(path.join(distRoot, 'robots.txt'), `User-agent: *
Allow: /
`);
  writeText(path.join(distRoot, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://bobdavies.co.uk/deals/</loc></url>
  <url><loc>https://bobdavies.co.uk/deals/library/</loc></url>
  <url><loc>https://bobdavies.co.uk/deals/settings/</loc></url>
</urlset>
`);
}
