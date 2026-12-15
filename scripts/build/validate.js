import fs from 'node:fs';
import path from 'node:path';
import { directorySize } from './files.js';

function walk(root, prefix = '') {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const rel = path.join(prefix, entry.name);
    const full = path.join(root, entry.name);
    return entry.isDirectory() ? walk(full, rel) : [rel.replace(/\\/g, '/')];
  });
}

export function validateDist(distRoot, manifest) {
  const errors = [];
  const warnings = [];
  const files = walk(distRoot);
  const indexPath = path.join(distRoot, 'index.html');
  if (!fs.existsSync(indexPath)) errors.push('dist/index.html missing');
  else {
    const html = fs.readFileSync(indexPath, 'utf8');
    if (!html.includes('deal-loading-state')) errors.push('root HTML does not contain the Deals loading state');
    if (html.includes('data-library-action=')) errors.push('root HTML should not pre-render interactive deal cards');
    if (html.includes('deal-card-skeleton') || html.includes('loading-grid')) errors.push('root HTML should use a simple loading state, not filler cards');
    if (!html.includes('What is on sale right now?')) errors.push('root HTML missing generic heading');
    if (!html.includes('name="llms:instructions"')) errors.push('root HTML missing llms instructions meta discovery');
    if (!html.includes('type="text/llms.txt"')) errors.push('root HTML missing inline agent bootstrap');
    if (!html.includes('data-agent-scope="dashboard-controls"')) errors.push('root HTML missing scoped dashboard agent instructions');
    if (html.includes('fonts.googleapis.com') || html.includes('fonts.gstatic.com')) errors.push('root HTML depends on render-blocking third-party font CSS');
    if (!html.includes('rel="preload"') || !html.includes('assets/fonts/libre-franklin-latin.woff2')) errors.push('root HTML missing local font preload');
    for (const needle of ['rel="canonical"', 'property="og:image"', 'property="og:image:width" content="1200"', 'property="og:image:height" content="630"', 'name="twitter:card" content="summary_large_image"', 'type="application/ld+json"']) {
      if (!html.includes(needle)) errors.push(`root HTML missing metadata: ${needle}`);
    }
    if (/deals-library\/v1["']\s*[:=]/i.test(html)) warnings.push('root HTML appears to embed reader library state key');
  }

  const manifestTargets = [
    ...(manifest.markets || []).map((market) => market.file),
    ...(manifest.catalogs || []).map((catalog) => catalog.file),
    manifest.thumbnails?.file
  ].filter(Boolean);
  for (const file of manifestTargets) {
    if (!files.includes(file)) errors.push(`manifest target missing: ${file}`);
    if (!/\.[0-9a-f]{16}\.json$/.test(file)) errors.push(`manifest target is not content-addressed: ${file}`);
  }
  for (const required of ['data/manifest.json', 'ownership.schema.json', 'ownership.example.json', 'agent-instructions.md', 'llms.txt', 'agent/index.json', 'agent/library-import.md', 'agent/browser-api.md', 'agent/browser-cdp.md', 'agent/matching.md', 'agent/catalogue-lookups.md', 'agent/xbox-review-lookup.md', 'agent/local-agent/index.json', 'agent/local-agent/guides/README.md', 'agent/local-agent/guides/gog.md', 'agent/local-agent/guides/epic.md', 'agent/local-agent/guides/itch.md', 'agent/local-agent/guides/amazon-luna.md', 'agent/local-agent/cdp.mjs.txt', 'agent/local-agent/incremental.mjs.txt', 'agent/local-agent/collect-gog-library.mjs.txt', 'agent/local-agent/collect-epic-transactions.mjs.txt', 'agent/local-agent/collect-itch-library.mjs.txt', 'agent/local-agent/collect-luna-claims.mjs.txt', 'assets/app.js', 'assets/agent-api.js', 'assets/library-view.js', 'assets/style.css', 'assets/fonts/libre-franklin-latin.woff2', 'assets/fonts/bricolage-grotesque-latin.woff2', 'library/index.html', 'settings/index.html', 'og/index.jpg', 'og/library.jpg', 'og/settings.jpg']) {
    if (!files.includes(required)) errors.push(`required output missing: ${required}`);
  }
  if (files.includes('library/index.html')) {
    const html = fs.readFileSync(path.join(distRoot, 'library/index.html'), 'utf8');
    if (!html.includes('id="library-controls"')) errors.push('library HTML missing independent library controls');
    if (!html.includes('data-agent-scope="library-view"')) errors.push('library HTML missing scoped library-view agent instructions');
  }
  if (files.includes('settings/index.html')) {
    const html = fs.readFileSync(path.join(distRoot, 'settings/index.html'), 'utf8');
    if (!html.includes('data-agent-scope="library-import"')) errors.push('settings HTML missing scoped import agent instructions');
    if (!html.includes('id="library-upload"') || !html.includes('id="library-file"')) errors.push('settings HTML missing canonical state upload controls');
    if (html.includes('id="library-paste"')) errors.push('settings HTML should not expose a raw paste import control');
    if (!html.includes('id="data-stats"')) errors.push('settings HTML missing data stats panel');
  }
  for (const image of ['og/index.jpg', 'og/library.jpg', 'og/settings.jpg']) {
    const imagePath = path.join(distRoot, image);
    if (fs.existsSync(imagePath)) {
      const bytes = fs.readFileSync(imagePath);
      if (bytes.length < 5_000 || bytes[0] !== 0xff || bytes[1] !== 0xd8) errors.push(`OpenGraph image is missing or not a substantive JPEG: ${image}`);
    }
  }
  if (files.includes('agent-instructions.md')) {
    const instructions = fs.readFileSync(path.join(distRoot, 'agent-instructions.md'), 'utf8');
    for (const needle of ['./agent/library-import.md', './agent/browser-api.md', './agent/browser-cdp.md', './agent/matching.md', './agent/local-agent/index.json']) {
      if (!instructions.includes(needle)) errors.push(`agent entrypoint missing resource link: ${needle}`);
    }
    for (const leakedDetail of ['getFilteredProducts', 'ajaxGetOrderHistory', 'ClaimsContextQuery', 'steamapps/appmanifest_', 'Purchase History.json']) {
      if (instructions.includes(leakedDetail)) errors.push(`agent entrypoint has regressed into a source-specific dumping ground: ${leakedDetail}`);
    }
  }
  if (files.includes('agent/index.json')) {
    const agentIndex = JSON.parse(fs.readFileSync(path.join(distRoot, 'agent/index.json'), 'utf8'));
    for (const document of agentIndex.documents || []) {
      if (!files.includes(document.file)) errors.push(`agent index links missing document: ${document.file}`);
    }
    if (agentIndex.entrypoints?.localAgentReference !== 'agent/local-agent/index.json') errors.push('agent index does not link the local-agent reference index');
  }
  if (files.includes('agent/local-agent/index.json')) {
    const localIndex = JSON.parse(fs.readFileSync(path.join(distRoot, 'agent/local-agent/index.json'), 'utf8'));
    for (const entry of (localIndex.files || []).filter((item) => item.executableName?.startsWith('collect-'))) {
      if (!entry.guide) errors.push(`collector entry missing paired acquisition guide: ${entry.executableName}`);
      else if (!files.includes(entry.guide)) errors.push(`collector guide missing from output: ${entry.guide}`);
      if (!entry.incrementalSupport?.level) errors.push(`collector entry missing incremental support metadata: ${entry.executableName}`);
    }
    const guideText = (name) => fs.readFileSync(path.join(distRoot, 'agent/local-agent/guides', name), 'utf8');
    const guideNeedles = [
      ['steam.md', 'steamapps/appmanifest_'],
      ['google-play.md', 'Purchase History.json'],
      ['gog.md', 'getFilteredProducts'],
      ['epic.md', 'ajaxGetOrderHistory'],
      ['itch.md', 'my-purchases?page'],
      ['amazon-luna.md', 'ClaimsContextQuery']
    ];
    for (const [guide, needle] of guideNeedles) {
      const file = `agent/local-agent/guides/${guide}`;
      if (files.includes(file) && !guideText(guide).includes(needle)) errors.push(`acquisition guide ${guide} missing required contract: ${needle}`);
    }
    for (const guide of ['steam.md', 'google-play.md', 'gog.md', 'epic.md', 'itch.md', 'amazon-luna.md', 'xbox-microsoft.md', 'playstation.md', 'nintendo.md', 'trueachievements.md']) {
      const file = `agent/local-agent/guides/${guide}`;
      if (files.includes(file) && !guideText(guide).includes('## Incremental collection')) errors.push(`acquisition guide ${guide} missing incremental collection contract`);
    }
  }
  if (files.includes('agent/browser-api.md')) {
    const browserApi = fs.readFileSync(path.join(distRoot, 'agent/browser-api.md'), 'utf8');
    if (!browserApi.includes('window.dealsAgent')) errors.push('browser API document missing window.dealsAgent contract');
  }
  if (files.includes('agent/browser-cdp.md')) {
    const cdp = fs.readFileSync(path.join(distRoot, 'agent/browser-cdp.md'), 'utf8');
    if (!cdp.includes('Runtime.evaluate')) errors.push('browser CDP document missing Runtime.evaluate contract');
  }
  if (files.includes('ownership.schema.json')) {
    const schema = JSON.parse(fs.readFileSync(path.join(distRoot, 'ownership.schema.json'), 'utf8'));
    if (!schema.$defs?.item?.properties?.dealKey) errors.push('ownership schema missing dealKey');
  }
  for (const file of files.filter((name) => name.endsWith('.json'))) {
    try {
      JSON.parse(fs.readFileSync(path.join(distRoot, file), 'utf8'));
    } catch (error) {
      errors.push(`invalid JSON ${file}: ${error.message}`);
    }
  }
  const bytes = directorySize(distRoot);
  if (bytes > 250 * 1024 * 1024) errors.push(`dist exceeds 250 MiB design budget (${bytes} bytes)`);
  if (files.some((file) => file.startsWith('cache/'))) errors.push('cache internals copied into dist');

  return { ok: errors.length === 0, errors, warnings, files: files.length, bytes };
}
