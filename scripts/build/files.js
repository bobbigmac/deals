import fs from 'node:fs';
import path from 'node:path';
import { ensureDir } from '../cache/io.js';

export function prepareDist(distRoot) {
  fs.rmSync(distRoot, { recursive: true, force: true });
  ensureDir(distRoot);
}

export function copyAssets(srcRoot, distRoot) {
  const source = path.join(srcRoot, 'assets');
  const target = path.join(distRoot, 'assets');
  if (!fs.existsSync(source)) return;
  fs.cpSync(source, target, { recursive: true });
}

export function writeText(file, content) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, content);
}

export function directorySize(root) {
  let total = 0;
  if (!fs.existsSync(root)) return total;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const file = path.join(root, entry.name);
    if (entry.isDirectory()) total += directorySize(file);
    else total += fs.statSync(file).size;
  }
  return total;
}
