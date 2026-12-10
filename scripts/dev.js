#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { extractCacheBranch, fetchCacheBranch } from './cache/branch.js';

const ROOT = process.cwd();
const DIST_ROOT = path.join(ROOT, 'dist');
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 4173;
const BRANCH_CACHE_PARENT = path.join(ROOT, '.working', 'branch-cache');
const BRANCH_CACHE_ROOT = path.join(BRANCH_CACHE_PARENT, 'cache');
const LOCAL_CACHE_ROOT = path.join(ROOT, 'cache');

const MIME_TYPES = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm'
}));

function usage() {
  return `Usage: npm run dev -- [options]

Builds dist/ from the deployed cache-data branch and serves it locally at /deals/.

Options:
  --host <host>       Listen host (default ${DEFAULT_HOST})
  --port <port>       Listen port (default ${DEFAULT_PORT}, or PORT env)
  --local-cache       Use root ./cache as-is; do not fetch/extract origin/cache-data
  --cache-root <dir>  Use an existing cache directory as-is
  --no-build          Serve existing dist/ without rebuilding
  --no-watch          Do not rebuild when src/, scripts/ or config/ changes
  --help              Show this help

The default branch-cache mode fetches only Git machine state. It never runs the
storefront ingestion pipeline or repeats marketplace calls.
`;
}

function parseArgs(argv) {
  const options = {
    host: DEFAULT_HOST,
    port: Number(process.env.PORT || DEFAULT_PORT),
    cacheMode: 'branch',
    cacheRoot: null,
    build: true,
    watch: true
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      console.log(usage());
      process.exit(0);
    } else if (arg === '--host') {
      options.host = argv[++index];
    } else if (arg === '--port') {
      options.port = Number(argv[++index]);
    } else if (arg === '--local-cache') {
      options.cacheMode = 'local';
    } else if (arg === '--cache-root') {
      options.cacheMode = 'path';
      options.cacheRoot = path.resolve(argv[++index] || '');
    } else if (arg === '--no-build') {
      options.build = false;
    } else if (arg === '--no-watch') {
      options.watch = false;
    } else {
      throw new Error(`Unknown option: ${arg}\n\n${usage()}`);
    }
  }
  if (!options.host) throw new Error('Missing value for --host');
  if (!Number.isInteger(options.port) || options.port <= 0 || options.port > 65535) throw new Error(`Invalid port: ${options.port}`);
  if (options.cacheMode === 'path' && !options.cacheRoot) throw new Error('Missing value for --cache-root');
  return options;
}

function chooseCache(options) {
  if (options.cacheMode === 'path') {
    if (!fs.existsSync(path.join(options.cacheRoot, 'manifest.json'))) throw new Error(`No cache manifest at ${options.cacheRoot}`);
    console.log(`Using explicit cache: ${options.cacheRoot}`);
    return options.cacheRoot;
  }
  if (options.cacheMode === 'local') {
    if (!fs.existsSync(path.join(LOCAL_CACHE_ROOT, 'manifest.json'))) throw new Error('No local cache/manifest.json; restore cache-data or run the pipeline first.');
    console.log('Using root ./cache as-is (--local-cache).');
    return LOCAL_CACHE_ROOT;
  }

  const fetched = fetchCacheBranch({ cwd: ROOT });
  if (fetched.ok) {
    const extracted = extractCacheBranch({ cwd: ROOT, ref: fetched.ref, parent: BRANCH_CACHE_PARENT });
    if (extracted.ok) {
      console.log(`Using deployed cache-data branch at ${fetched.sha.slice(0, 12)}; storefront ingestion is not run.`);
      return extracted.cacheRoot;
    }
    console.warn(`cache-data extraction failed: ${extracted.error}`);
  } else {
    console.warn(`cache-data fetch failed: ${fetched.error}`);
  }

  if (fs.existsSync(path.join(BRANCH_CACHE_ROOT, 'manifest.json'))) {
    console.warn('Falling back to the previously extracted branch cache in .working/branch-cache.');
    return BRANCH_CACHE_ROOT;
  }
  if (fs.existsSync(path.join(LOCAL_CACHE_ROOT, 'manifest.json'))) {
    console.warn('Falling back to root ./cache. Use --local-cache to silence the branch-cache warning.');
    return LOCAL_CACHE_ROOT;
  }
  throw new Error('No usable cache found. The dev server does not run ingestion; restore cache-data or run npm run pipeline explicitly.');
}

function runBuild(cacheRoot) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/build.js'], {
      cwd: ROOT,
      env: { ...process.env, DEALS_CACHE_ROOT: cacheRoot },
      stdio: 'inherit'
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`build exited ${signal || code}`));
    });
  });
}

function safeJoin(root, requestPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch (_) {
    return null;
  }
  const normalized = path.normalize(decoded).replace(/^([/\\])+/, '');
  const full = path.join(root, normalized);
  if (!full.startsWith(root + path.sep) && full !== root) return null;
  return full;
}

function fileForRequest(urlPath) {
  let pathname = urlPath || '/';
  if (pathname === '/') return { redirect: '/deals/' };
  if (pathname === '/deals') return { redirect: '/deals/' };
  if (pathname.startsWith('/deals/')) pathname = pathname.slice('/deals'.length);
  let full = safeJoin(DIST_ROOT, pathname);
  if (!full) return { file: null };
  if (fs.existsSync(full) && fs.statSync(full).isDirectory()) full = path.join(full, 'index.html');
  if (!fs.existsSync(full) && !path.extname(full)) full = `${full}.html`;
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return { file: null };
  return { file: full };
}

function serve(options) {
  const server = http.createServer((request, response) => {
    if (!['GET', 'HEAD'].includes(request.method || '')) {
      response.writeHead(405, { allow: 'GET, HEAD' });
      response.end('Method not allowed');
      return;
    }
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const target = fileForRequest(url.pathname);
    if (target.redirect) {
      response.writeHead(302, { location: target.redirect });
      response.end();
      return;
    }
    if (!target.file) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      response.end('Not found');
      return;
    }
    const type = MIME_TYPES.get(path.extname(target.file).toLowerCase()) || 'application/octet-stream';
    response.writeHead(200, {
      'content-type': type,
      'content-length': fs.statSync(target.file).size,
      'cache-control': 'no-store'
    });
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    fs.createReadStream(target.file).pipe(response);
  });
  server.listen(options.port, options.host, () => {
    console.log(`Deals dev server: http://${options.host}:${options.port}/deals/`);
    console.log('Press Ctrl+C to stop.');
  });
  return server;
}

function startWatch(cacheRoot) {
  const watched = ['src', 'scripts', 'config'].map((name) => path.join(ROOT, name)).filter((entry) => fs.existsSync(entry));
  let timer = null;
  let building = false;
  let queued = false;
  const rebuild = (reason) => {
    if (building) {
      queued = true;
      return;
    }
    building = true;
    console.log(`rebuilding (${reason})`);
    runBuild(cacheRoot)
      .catch((error) => console.error(`rebuild failed: ${error.message}`))
      .finally(() => {
        building = false;
        if (queued) {
          queued = false;
          rebuild('queued changes');
        }
      });
  };
  const watchers = watched.map((target) => fs.watch(target, { recursive: true }, (_event, filename) => {
    if (!filename || String(filename).startsWith('dev.js')) return;
    clearTimeout(timer);
    timer = setTimeout(() => rebuild(String(filename)), 250);
  }));
  return () => watchers.forEach((watcher) => watcher.close());
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const cacheRoot = chooseCache(options);
  if (options.build) await runBuild(cacheRoot);
  const server = serve(options);
  const stopWatch = options.watch ? startWatch(cacheRoot) : null;
  const shutdown = () => {
    if (stopWatch) stopWatch();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500).unref();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
