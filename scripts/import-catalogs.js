#!/usr/bin/env node
import { refreshCatalogs } from './catalog/ephellon.js';

const force = process.argv.includes('--force') || process.env.CATALOG_FORCE === '1';
const cacheRoot = process.env.DEALS_CACHE_ROOT || 'cache';

try {
  const result = await refreshCatalogs({ cacheRoot, force });
  console.log(JSON.stringify(result, null, 2));
  if (result.results.some((entry) => entry.status === 'failed')) process.exitCode = 1;
} catch (error) {
  console.error(error.stack || error.message);
  process.exitCode = 1;
}
