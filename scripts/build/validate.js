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
    if (!html.includes('deal-card')) errors.push('root HTML does not contain pre-rendered deal cards');
    if (!html.includes('What is on sale right now?')) errors.push('root HTML missing generic heading');
    if (!html.includes('name="llms:instructions"')) errors.push('root HTML missing llms instructions meta discovery');
    if (!html.includes('type="text/llms.txt"')) errors.push('root HTML missing inline agent bootstrap');
    if (!html.includes('data-agent-scope="dashboard-controls"')) errors.push('root HTML missing scoped dashboard agent instructions');
    if (!html.includes('data-library-action="owned"') || !html.includes('data-library-action="ignored"')) errors.push('pre-rendered cards missing Own/Reject state controls');
    if (/deals-library\/v1["']\s*[:=]/i.test(html)) warnings.push('root HTML appears to embed reader library state key');
  }

  for (const market of manifest.markets || []) {
    if (!files.includes(market.file)) errors.push(`manifest target missing: ${market.file}`);
  }
  for (const required of ['data/manifest.json', 'data/featured.json', 'ownership.schema.json', 'agent-instructions.md', 'llms.txt', 'assets/app.js', 'assets/agent-api.js', 'assets/style.css']) {
    if (!files.includes(required)) errors.push(`required output missing: ${required}`);
  }
  if (files.includes('agent-instructions.md')) {
    const instructions = fs.readFileSync(path.join(distRoot, 'agent-instructions.md'), 'utf8');
    for (const needle of ['window.dealsAgent', 'Purchase History.json', 'Google Play Store', 'steamapps/appmanifest_', 'Runtime.evaluate']) {
      if (!instructions.includes(needle)) errors.push(`agent instructions missing required guidance: ${needle}`);
    }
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
