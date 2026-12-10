import { escapeHtml } from '../cache/io.js';

export function pageLayout({ title, description, body, depth = 0, pageClass = '' }) {
  const prefix = depth ? '../'.repeat(depth) : './';
  return `<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="color-scheme" content="dark light">
  <script>
    (function () {
      try {
        var settings = JSON.parse(localStorage.getItem('deals-settings/v1') || '{}');
        if (settings.theme) document.documentElement.dataset.theme = settings.theme;
      } catch (_) {}
    }());
  </script>
  <link rel="stylesheet" href="${prefix}assets/style.css">
  <script type="module" src="${prefix}assets/app.js"></script>
</head>
<body class="${escapeHtml(pageClass)}">
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="site-header">
    <nav class="site-nav" aria-label="Site">
      <a class="brand" href="${prefix}">Deals</a>
      <a href="${prefix}">Dashboard</a>
      <a href="${prefix}library/">Library import</a>
      <a href="${prefix}agent-instructions.md">Agent instructions</a>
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
