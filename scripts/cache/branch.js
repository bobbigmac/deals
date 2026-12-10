import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ensureDir } from './io.js';

function run(command, args, { cwd, encoding = 'utf8', input, maxBuffer = 64 * 1024 * 1024 } = {}) {
  const result = spawnSync(command, args, { cwd, encoding, input, maxBuffer });
  if (result.error) return { ok: false, error: result.error.message, result };
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || '').trim();
    return { ok: false, error: detail || `${command} exited ${result.status}`, result };
  }
  return { ok: true, result };
}

export function fetchCacheBranch({ cwd = process.cwd(), remote = 'origin', branch = 'cache-data' } = {}) {
  const fetch = run('git', ['fetch', remote, branch, '--depth=1'], { cwd });
  if (!fetch.ok) return { ok: false, error: fetch.error };
  const ref = `${remote}/${branch}`;
  const sha = run('git', ['rev-parse', '--verify', ref], { cwd });
  if (!sha.ok) return { ok: false, error: sha.error };
  return { ok: true, ref, sha: sha.result.stdout.trim() };
}

export function extractCacheBranch({ cwd = process.cwd(), ref = 'origin/cache-data', parent }) {
  if (!parent) throw new Error('extractCacheBranch requires a parent directory');
  const resolvedParent = path.resolve(parent);
  const resolvedCache = path.resolve(cwd, 'cache');
  if (resolvedParent === resolvedCache || resolvedParent === path.parse(resolvedParent).root) {
    throw new Error(`Refusing to use unsafe extraction parent: ${resolvedParent}`);
  }
  fs.rmSync(resolvedParent, { recursive: true, force: true });
  ensureDir(resolvedParent);
  const archive = run('git', ['archive', '--format=tar', ref, 'cache'], {
    cwd,
    encoding: null,
    maxBuffer: 256 * 1024 * 1024
  });
  if (!archive.ok) return { ok: false, error: archive.error };
  const extract = run('tar', ['-x', '-C', resolvedParent], {
    cwd,
    input: archive.result.stdout,
    maxBuffer: 256 * 1024 * 1024
  });
  if (!extract.ok) return { ok: false, error: extract.error };
  const cacheRoot = path.join(resolvedParent, 'cache');
  if (!fs.existsSync(path.join(cacheRoot, 'manifest.json'))) {
    return { ok: false, error: `${ref} did not produce cache/manifest.json` };
  }
  return { ok: true, cacheRoot };
}

export function installExtractedCache({ extractedCacheRoot, targetRoot, backupRoot }) {
  if (!fs.existsSync(path.join(extractedCacheRoot, 'manifest.json'))) {
    throw new Error(`Extracted cache has no manifest: ${extractedCacheRoot}`);
  }
  const target = path.resolve(targetRoot);
  const backup = path.resolve(backupRoot);
  ensureDir(path.dirname(target));
  ensureDir(path.dirname(backup));
  const hadTarget = fs.existsSync(target);
  if (hadTarget) {
    fs.rmSync(backup, { recursive: true, force: true });
    fs.renameSync(target, backup);
  }
  try {
    fs.renameSync(extractedCacheRoot, target);
  } catch (error) {
    if (hadTarget && fs.existsSync(backup) && !fs.existsSync(target)) fs.renameSync(backup, target);
    throw error;
  }
  return { targetRoot: target, backupRoot: hadTarget ? backup : null };
}

export function restoreCacheBranch({
  cwd = process.cwd(),
  targetRoot = path.join(cwd, 'cache'),
  backupRoot = path.join(cwd, '.working', 'cache-backup'),
  extractionParent = path.join(cwd, '.working', 'cache-branch-restore')
} = {}) {
  const fetched = fetchCacheBranch({ cwd });
  if (!fetched.ok) return { ok: false, error: fetched.error };
  const extracted = extractCacheBranch({ cwd, ref: fetched.ref, parent: extractionParent });
  if (!extracted.ok) return { ok: false, error: extracted.error, sha: fetched.sha };
  const installed = installExtractedCache({
    extractedCacheRoot: extracted.cacheRoot,
    targetRoot,
    backupRoot
  });
  return { ok: true, sha: fetched.sha, ...installed };
}
