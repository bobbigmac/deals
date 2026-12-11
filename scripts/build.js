#!/usr/bin/env node
import path from 'node:path';
import { copyAssets, prepareDist, writeText } from './build/files.js';
import { renderIndex } from './build/render-index.js';
import { renderLibraryPage } from './build/render-library-page.js';
import { renderSettingsPage } from './build/render-settings-page.js';
import { renderAgentLayer } from './build/render-agent-layer.js';
import { renderCrawlerFiles } from './build/render-crawler-files.js';
import { renderLocalAgentReference } from './build/render-local-agent-reference.js';
import { writePublishData } from './build/render-data.js';
import { validateDist } from './build/validate.js';
import { writeOpenGraphImages } from './build/og-images.js';
import { nowIso, writeJsonAtomic } from './cache/io.js';

const ROOT = process.cwd();
const CACHE_ROOT = process.env.DEALS_CACHE_ROOT || path.join(ROOT, 'cache');
const DIST_ROOT = path.join(ROOT, 'dist');

async function main() {
  const generatedAt = nowIso();
  prepareDist(DIST_ROOT);
  copyAssets(path.join(ROOT, 'src'), DIST_ROOT);

  const publish = writePublishData(CACHE_ROOT, DIST_ROOT, generatedAt);
  if (!publish.markets.length || !publish.markets.some((market) => market.items.length)) {
    throw new Error('No publishable cache data found. Run npm run pipeline first or restore the cache-data branch.');
  }

  writeText(path.join(DIST_ROOT, 'index.html'), renderIndex({
    manifest: publish.manifest,
    generatedAt
  }));
  writeText(path.join(DIST_ROOT, 'library', 'index.html'), renderLibraryPage({ manifest: publish.manifest }));
  writeText(path.join(DIST_ROOT, 'settings', 'index.html'), renderSettingsPage({ manifest: publish.manifest }));
  renderLocalAgentReference(ROOT, DIST_ROOT);
  renderAgentLayer(ROOT, DIST_ROOT);
  renderCrawlerFiles(DIST_ROOT);
  await writeOpenGraphImages(DIST_ROOT);

  const validation = validateDist(DIST_ROOT, publish.manifest);
  writeJsonAtomic(path.join(DIST_ROOT, 'build-report.json'), {
    schemaVersion: 1,
    generatedAt,
    ...validation
  }, { pretty: true });
  for (const warning of validation.warnings) console.warn(`build warning: ${warning}`);
  if (!validation.ok) {
    for (const error of validation.errors) console.error(`build error: ${error}`);
    throw new Error(`Build validation failed with ${validation.errors.length} error(s)`);
  }
  console.log(`Built dist: ${validation.files} files, ${(validation.bytes / 1024 / 1024).toFixed(2)} MiB, ${publish.manifest.markets.length} market shard(s).`);
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
