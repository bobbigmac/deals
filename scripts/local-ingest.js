#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { restoreCacheBranch } from './cache/branch.js';

const ROOT = process.cwd();
const LOG_DIR = path.join(ROOT, '.working', 'ingest-logs');

function usage() {
  return `Usage: npm run ingest:local -- [pipeline options]

Restores root ./cache from origin/cache-data, runs the normal ingestion pipeline
against that same baseline used by Actions, and writes a local transcript under
.working/ingest-logs/.

Options handled here:
  --local-cache       Do not restore cache-data first; use root ./cache as-is
  --log-file <path>   Explicit transcript path
  --help              Show this help

Other arguments are passed through to scripts/pipeline.js, for example:
  npm run ingest:local -- --source=steam:gb

There is no force/full bypass for freshness, cursors or backoff. If cache state is
wrong, repair that state explicitly rather than refetching blindly.
`;
}

function timestamp() {
  return `${new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}Z`;
}

function parseArgs(argv) {
  const options = { localCache: false, logFile: null, pipelineArgs: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      console.log(usage());
      process.exit(0);
    } else if (arg === '--local-cache') {
      options.localCache = true;
    } else if (arg === '--log-file') {
      options.logFile = path.resolve(argv[++index] || '');
    } else {
      options.pipelineArgs.push(arg);
    }
  }
  if (!options.logFile) options.logFile = path.join(LOG_DIR, `ingest-${timestamp()}.log`);
  return options;
}

function writeBoth(stream, data) {
  process.stdout.write(data);
  stream.write(data);
}

function line(stream, text) {
  writeBoth(stream, `${text}\n`);
}

function runPipeline(options, stream) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/pipeline.js', ...options.pipelineArgs], {
      cwd: ROOT,
      env: { ...process.env, DEALS_LOG_REQUESTS: '1' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    child.stdout.on('data', (data) => writeBoth(stream, data));
    child.stderr.on('data', (data) => writeBoth(stream, data));
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  fs.mkdirSync(path.dirname(options.logFile), { recursive: true });
  const stream = fs.createWriteStream(options.logFile, { flags: 'a' });
  let exitCode = 0;
  try {
    line(stream, `local ingest transcript started ${new Date().toISOString()}`);
    line(stream, `log file: ${options.logFile}`);
    if (options.localCache) {
      line(stream, 'cache baseline: using root ./cache as-is because --local-cache was supplied');
    } else {
      line(stream, 'cache baseline: fetching and restoring origin/cache-data before ingestion');
      const restored = restoreCacheBranch({ cwd: ROOT });
      if (!restored.ok) throw new Error(`Unable to restore cache-data baseline: ${restored.error}`);
      line(stream, `cache baseline: restored ${restored.sha}; previous root cache is preserved at ${restored.backupRoot || 'none'}`);
    }

    line(stream, `pipeline command: node scripts/pipeline.js ${options.pipelineArgs.join(' ')}`.trim());
    const result = await runPipeline(options, stream);
    line(stream, `pipeline exited: ${result.signal || result.code}`);

    const report = spawnSync(process.execPath, ['scripts/report-run.js'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024
    });
    if (report.stdout) writeBoth(stream, report.stdout);
    if (report.stderr) writeBoth(stream, report.stderr);
    exitCode = result.code ?? 1;
  } catch (error) {
    line(stream, `local ingest failed before completion: ${error.stack || error.message}`);
    exitCode = 1;
  } finally {
    line(stream, `local ingest transcript finished ${new Date().toISOString()}`);
    stream.end();
  }
  process.exitCode = exitCode;
}

main();
