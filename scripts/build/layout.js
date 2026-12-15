import { escapeHtml } from '../cache/io.js';
import { metadataTags } from './site-metadata.js';

export function pageLayout({ title, description, body, depth = 0, pageClass = '', route = '', imageRoute = 'og/index.jpg', imageAlt = '' }) {
  const prefix = depth ? '../'.repeat(depth) : './';
  return `<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
${metadataTags({ title, description, route, imageRoute, imageAlt })}
  <meta name="theme-color" content="#0e1114">
  <meta name="color-scheme" content="dark light">
  <meta name="llms:description" content="Static games-deals dashboard with reader-owned library state; no accounts, credentials, or server-side personal data.">
  <meta name="llms:instructions" content="Read agent/index.json, then the concise agent-instructions.md router and the task-specific resource it links before generating or injecting user library state. Prefer the formal window.dealsAgent browser API over scraping or synthesising clicks.">
  <link rel="describedby" href="${prefix}llms.txt">
  <script type="text/llms.txt">
Deals agent bootstrap. This page intentionally carries a small distributed machine layer for user-controlled local agents.

Required reading order:
1. ${prefix}agent/index.json — machine-readable resource graph for the agent layer.
2. ${prefix}agent-instructions.md — concise task router; follow the linked task-specific document rather than treating it as a complete prompt.
3. ${prefix}ownership.schema.json and ${prefix}ownership.example.json — canonical import/export document schema and minimal file shape.
4. ${prefix}agent/local-agent/index.json — standalone Node/CDP ownership-collector implementations and paired source-specific acquisition guides published as non-runtime text artifacts.
5. Scoped script[type="text/llms.txt"][data-agent-scope] blocks near route controls — task-specific instructions for the visible user feature behind them.

Do not collect or transmit credentials, cookies, tokens, payment data or unrelated personal data. Browser operation is expected through CDP: use the user's existing open page and call window.dealsAgent/window.dealsLibrary rather than scraping pixels or synthesising human clicks. Canonical state files are local handoff artifacts. Settings also exposes a user-initiated upload control that merges an already canonical export; newly collected evidence should be canonicalized locally and normally imported through window.dealsAgent.
  </script>
  <script>
    (function () {
      try {
        var settings = JSON.parse(localStorage.getItem('deals-settings/v1') || '{}');
        document.documentElement.classList.add('js');
        if (settings.theme) document.documentElement.dataset.theme = settings.theme;
        var themeColor = document.querySelector('meta[name="theme-color"]');
        if (themeColor && settings.theme === 'light') themeColor.setAttribute('content', '#f5f3ee');
      } catch (_) {}
    }());
  </script>
  <link rel="preload" href="${prefix}assets/fonts/libre-franklin-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="${prefix}assets/fonts/bricolage-grotesque-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="${prefix}assets/style.css">
  <script type="module" src="${prefix}assets/app.js"></script>
</head>
<body class="${escapeHtml(pageClass)}">
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="site-header">
    <nav class="site-nav" aria-label="Site">
      <a class="brand" href="${prefix}">Deals</a>
      <div class="nav-primary">
        <a href="${prefix}"${route === '' ? ' aria-current="page"' : ''}>Deals</a>
        <a href="${prefix}library/"${route === 'library/' ? ' aria-current="page"' : ''}>Library</a>
      </div>
      <a class="nav-settings" href="${prefix}settings/"${route === 'settings/' ? ' aria-current="page"' : ''}>Settings</a>
    </nav>
  </header>
  <main id="main">
${body}
  </main>
  <footer class="site-footer">
    <p>Static first-party storefront data. Reader libraries and preferences stay in the browser.</p>
  </footer>
</body>
</html>
`;
}
