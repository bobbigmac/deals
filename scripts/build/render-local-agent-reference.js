import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeJsonAtomic } from '../cache/io.js';
import { writeText } from './files.js';

const DESCRIPTIONS = {
  'cdp.mjs': 'Shared localhost Chrome DevTools Protocol target discovery, WebSocket command, network-recording, redaction, atomic-write and CLI helpers.',
  'ownership-utils.mjs': 'Shared title-key/count/date/network summary helpers for ownership normalization.',
  'collect-gog-library.mjs': 'GOG account-library collector using the signed-in account page and its getFilteredProducts endpoint.',
  'collect-epic-transactions.mjs': 'Epic Games Store transaction-history collector using the signed-in purchases page and sanitized ajaxGetOrderHistory responses.',
  'collect-itch-library.mjs': 'itch.io my-purchases collector using explicit HTML pagination, exact data-game_id values and token-stripped canonical project URLs.',
  'collect-luna-claims.mjs': 'Amazon Luna/Prime Gaming claims collector using the signed-in My Collection page and a lean paginated ClaimsContextQuery projection.',
  'collect-xbox-access-library.mjs': 'Xbox web access-library collector using the existing play.xbox.com library tab and virtualized React row state.',
  'collect-ms-orders.mjs': 'Microsoft account order-history collector using the existing seven-year billing orders tab and its own continuation behaviour.',
  'collect-playstation-library.mjs': 'PlayStation purchased-library collector using the signed-in library.playstation.com React rows and native pagination.',
  'collect-nintendo-transactions.mjs': 'Nintendo transaction-history collector using the signed-in ec.nintendo.com pages and rendered server/React state.',
  'collect-steam-library.mjs': 'Steam all-games library collector using the signed-in community profile games page and its in-page React games array.',
  'collect-trueachievements-collection.mjs': 'TrueAchievements collection collector using existing authenticated collection pages and native AJAX pagination controls.'
};

export function renderLocalAgentReference(root, distRoot) {
  const sourceRoot = path.join(root, 'scripts', 'local-agent');
  const targetRoot = path.join(distRoot, 'agent', 'local-agent');
  const files = fs.readdirSync(sourceRoot)
    .filter((name) => name.endsWith('.mjs'))
    .sort();
  const entries = files.map((name) => {
    const sourcePath = path.join(sourceRoot, name);
    const source = fs.readFileSync(sourcePath, 'utf8');
    const textName = `${name}.txt`;
    writeText(path.join(targetRoot, textName), source);
    return {
      file: `agent/local-agent/${textName}`,
      sourcePath: `scripts/local-agent/${name}`,
      executableName: name,
      bytes: Buffer.byteLength(source),
      lines: source.split('\n').length,
      sha256: crypto.createHash('sha256').update(source).digest('hex'),
      description: DESCRIPTIONS[name] || 'Local-agent reference module.'
    };
  });
  writeJsonAtomic(path.join(targetRoot, 'index.json'), {
    schemaVersion: 1,
    kind: 'bobdavies.deals/local-agent-reference/v1',
    generatedFrom: 'scripts/local-agent/',
    executionModel: 'standalone-node-cdp-not-browser-runtime',
    runtime: 'Node.js >=22.12.0, no npm dependencies',
    browserRequirement: 'Existing user-controlled Chromium-family browser with a localhost-only CDP endpoint and the relevant signed-in storefront tab already open.',
    usage: [
      'Copy all .mjs.txt files into one local private directory and remove the .txt suffix, preserving filenames.',
      'Run one collector with node, passing --output=<private-output-directory> and optional --match=<tab-url-substring>.',
      'Do not place output inside the public repository. The collectors write raw/, data/, state/ and reports/ under the selected output directory.',
      'The Deals client never imports or executes these files; they are published as text reference material for a user-controlled local IDE/agent.'
    ],
    files: entries
  }, { pretty: true });
  const readmePath = path.join(sourceRoot, 'README.md');
  if (fs.existsSync(readmePath)) writeText(path.join(targetRoot, 'README.md'), fs.readFileSync(readmePath, 'utf8'));
  return entries;
}
