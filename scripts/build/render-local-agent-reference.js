import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeJsonAtomic } from '../cache/io.js';
import { writeText } from './files.js';

const DESCRIPTIONS = {
  'cdp.mjs': 'Shared localhost Chrome DevTools Protocol target discovery, WebSocket command, network-recording, redaction, atomic-write and CLI helpers.',
  'ownership-utils.mjs': 'Shared title-key/count/date/network summary helpers for ownership normalization.',
  'incremental.mjs': 'Shared checkpoint, newest-first merge and scan-mode planning helpers for resumable ownership collectors.',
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

const GUIDES = {
  'collect-gog-library.mjs': 'gog.md',
  'collect-epic-transactions.mjs': 'epic.md',
  'collect-itch-library.mjs': 'itch.md',
  'collect-luna-claims.mjs': 'amazon-luna.md',
  'collect-xbox-access-library.mjs': 'xbox-microsoft.md',
  'collect-ms-orders.mjs': 'xbox-microsoft.md',
  'collect-playstation-library.mjs': 'playstation.md',
  'collect-nintendo-transactions.mjs': 'nintendo.md',
  'collect-steam-library.mjs': 'steam.md',
  'collect-trueachievements-collection.mjs': 'trueachievements.md'
};

const INCREMENTAL_SUPPORT = {
  'collect-epic-transactions.mjs': {
    level: 'strong',
    ordering: 'reverse-chronological createdAtMillis',
    resume: 'orderId/createdAtMillis checkpoint plus nextPageToken pagination',
    caveat: 'No lower-bound filter is known. Scan until the checkpoint timestamp/order boundary and merge orders by exact order ID.'
  },
  'collect-itch-library.mjs': {
    level: 'strong-date-only',
    ordering: 'reverse-chronological acquisition-date groups',
    resume: 'exact data-game_id plus acquisition-date checkpoint',
    caveat: 'Rows expose dates but not times. Incremental scans re-scan the newest checkpoint date and merge duplicate game/date evidence.'
  },
  'collect-luna-claims.mjs': {
    level: 'strong',
    ordering: 'reverse-chronological orderCreationDate',
    resume: 'order/item ID and orderCreationDate checkpoint plus nextToken pagination',
    caveat: 'No lower-bound startDate filter exists. Successful empty pages are terminal even when a token is returned.'
  },
  'collect-nintendo-transactions.mjs': {
    level: 'strong',
    ordering: 'reverse-chronological datetime and transactionId',
    resume: 'transactionId checkpoint plus /my/transactions/<page> pagination',
    caveat: 'The web surface covers approximately the last two years. The first run must exhaust available pages.'
  },
  'collect-ms-orders.mjs': {
    level: 'strong-date-only',
    ordering: 'reverse-chronological localSubmittedDate',
    resume: 'exact orderId checkpoint plus the page continuation control',
    caveat: 'Rows expose date-only values. Incremental scans re-scan the newest checkpoint date. The seven-year surface is finite and access state can change.'
  },
  'collect-gog-library.mjs': {
    level: 'weak-overlap',
    ordering: 'date_purchased sort selected, but rows do not expose purchase dates',
    resume: 'stable numeric product-id overlap checkpoint',
    caveat: 'Overlap is useful for discovery but cannot reconcile removals or hidden/state transitions; periodic full scans remain required.'
  },
  'collect-playstation-library.mjs': {
    level: 'weak-overlap',
    ordering: 'recently-purchased page order, without row-level purchase dates',
    resume: 'entitlement/product key boundary overlap checkpoint',
    caveat: 'Overlap is a cautious heuristic only; membership/access transitions require periodic full scans.'
  },
  'collect-xbox-access-library.mjs': {
    level: 'full-scan-required',
    ordering: 'Recently added exists in the UI but rows do not expose acquisition dates',
    resume: 'use Microsoft order history for additions; use the access library for current access state',
    caveat: 'This is a mutable entitlement/access surface, not a purchase ledger. Incremental overlap cannot prove revocation or subscription transitions.'
  },
  'collect-steam-library.mjs': {
    level: 'full-scan-required',
    ordering: 'no acquisition ordering or acquisition-date field exposed',
    resume: 'none',
    caveat: 'The profile games page is one in-memory library snapshot; there is no server-saving incremental scan available.'
  },
  'collect-trueachievements-collection.mjs': {
    level: 'full-scan-required',
    ordering: 'activity sorts such as Lastunlock are not acquisition ordering',
    resume: 'none',
    caveat: 'Collection rows are mutable and can be excluded/re-included; full scans are the reconciliation mechanism.'
  }
};

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

export function renderLocalAgentReference(root, distRoot) {
  const sourceRoot = path.join(root, 'scripts', 'local-agent');
  const targetRoot = path.join(distRoot, 'agent', 'local-agent');
  const files = fs.readdirSync(sourceRoot)
    .filter((name) => name.endsWith('.mjs'))
    .sort();

  const guideRoot = path.join(sourceRoot, 'guides');
  const guideFiles = fs.existsSync(guideRoot)
    ? fs.readdirSync(guideRoot).filter((name) => name.endsWith('.md')).sort()
    : [];
  const guides = guideFiles.map((name) => {
    const sourcePath = path.join(guideRoot, name);
    const source = fs.readFileSync(sourcePath, 'utf8');
    writeText(path.join(targetRoot, 'guides', name), source);
    return {
      file: `agent/local-agent/guides/${name}`,
      sourcePath: `scripts/local-agent/guides/${name}`,
      bytes: Buffer.byteLength(source),
      sha256: sha256(source),
      title: source.match(/^#\s+(.+)$/m)?.[1] || name
    };
  });

  const entries = files.map((name) => {
    const sourcePath = path.join(sourceRoot, name);
    const source = fs.readFileSync(sourcePath, 'utf8');
    const textName = `${name}.txt`;
    writeText(path.join(targetRoot, textName), source);
    const guideName = GUIDES[name];
    return {
      file: `agent/local-agent/${textName}`,
      sourcePath: `scripts/local-agent/${name}`,
      executableName: name,
      bytes: Buffer.byteLength(source),
      lines: source.split('\n').length,
      sha256: sha256(source),
      description: DESCRIPTIONS[name] || 'Local-agent reference module.',
      ...(INCREMENTAL_SUPPORT[name] ? { incrementalSupport: INCREMENTAL_SUPPORT[name] } : {}),
      ...(guideName ? { guide: `agent/local-agent/guides/${guideName}` } : {})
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
      'Read the guide linked by the chosen collector entry before running or modifying that collector.',
      'Copy all .mjs.txt files into one local private directory and remove the .txt suffix, preserving filenames.',
      'Run one collector with node, passing --output=<private-output-directory> and optional --match=<tab-url-substring>.',
      'After a successful full scan, collectors that support incremental updates default to scanning newest-first until they reach their checkpoint and then merge new rows into the prior normalized data.',
      'Use --scan-mode=full periodically or after a long interruption, account/library migration, failed merge, or suspected removal. Weak-overlap sources cannot reconcile removals incrementally.',
      'Do not place output inside the public repository. The collectors write raw/, data/, state/ and reports/ under the selected output directory.',
      'The Deals client never imports or executes these files; they are published as text reference material for a user-controlled local IDE/agent.'
    ],
    files: entries,
    guides
  }, { pretty: true });
  const readmePath = path.join(sourceRoot, 'README.md');
  if (fs.existsSync(readmePath)) writeText(path.join(targetRoot, 'README.md'), fs.readFileSync(readmePath, 'utf8'));
  return entries;
}
