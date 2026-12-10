import { escapeHtml } from '../cache/io.js';

export const SITE_TITLE = 'Deals';
export const SITE_URL = 'https://bobdavies.co.uk/deals/';
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

export function absoluteUrl(route = '') {
  return new URL(route, SITE_URL).toString();
}

function jsonLd({ title, description, route, imageRoute }) {
  const url = absoluteUrl(route);
  const data = {
    '@context': 'https://schema.org',
    '@type': route ? 'WebPage' : 'WebSite',
    '@id': `${url}#${route ? 'page' : 'website'}`,
    name: title,
    description,
    url,
    inLanguage: 'en-GB',
    image: {
      '@type': 'ImageObject',
      url: absoluteUrl(imageRoute),
      width: OG_IMAGE_WIDTH,
      height: OG_IMAGE_HEIGHT
    },
    publisher: {
      '@type': 'Person',
      name: 'Bob Davies',
      url: 'https://bobdavies.co.uk/'
    }
  };
  if (route) {
    data.isPartOf = {
      '@type': 'WebSite',
      '@id': `${SITE_URL}#website`,
      name: SITE_TITLE,
      url: SITE_URL
    };
  }
  return `  <script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

export function metadataTags({
  title,
  description,
  route = '',
  type = 'website',
  imageRoute = 'og/index.jpg',
  imageAlt = ''
}) {
  const canonical = absoluteUrl(route);
  const imageUrl = absoluteUrl(imageRoute);
  const alt = imageAlt || `Deals card: ${description}`;
  return [
    `  <meta name="description" content="${escapeHtml(description)}">`,
    '  <meta name="author" content="Bob Davies">',
    `  <link rel="canonical" href="${escapeHtml(canonical)}">`,
    '  <meta property="og:locale" content="en_GB">',
    `  <meta property="og:site_name" content="${escapeHtml(SITE_TITLE)}">`,
    `  <meta property="og:title" content="${escapeHtml(title)}">`,
    `  <meta property="og:description" content="${escapeHtml(description)}">`,
    `  <meta property="og:url" content="${escapeHtml(canonical)}">`,
    `  <meta property="og:type" content="${escapeHtml(type)}">`,
    `  <meta property="og:image" content="${escapeHtml(imageUrl)}">`,
    `  <meta property="og:image:width" content="${OG_IMAGE_WIDTH}">`,
    `  <meta property="og:image:height" content="${OG_IMAGE_HEIGHT}">`,
    `  <meta property="og:image:alt" content="${escapeHtml(alt)}">`,
    '  <meta name="twitter:card" content="summary_large_image">',
    `  <meta name="twitter:title" content="${escapeHtml(title)}">`,
    `  <meta name="twitter:description" content="${escapeHtml(description)}">`,
    `  <meta name="twitter:image" content="${escapeHtml(imageUrl)}">`,
    `  <meta name="twitter:image:alt" content="${escapeHtml(alt)}">`,
    jsonLd({ title, description, route, imageRoute })
  ].join('\n');
}
