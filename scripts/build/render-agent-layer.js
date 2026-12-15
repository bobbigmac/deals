import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeJsonAtomic } from '../cache/io.js';
import { writeText } from './files.js';

const AGENT_DOCUMENTS = [
  { source: 'library-import.md', target: 'agent/library-import.md', concern: 'library-import', relatedCode: ['src/assets/library.js', 'schema/ownership.schema.json'] },
  { source: 'browser-api.md', target: 'agent/browser-api.md', concern: 'browser-api', relatedCode: ['src/assets/agent-api.js', 'src/assets/app.js'] },
  { source: 'browser-cdp.md', target: 'agent/browser-cdp.md', concern: 'browser-cdp', relatedCode: ['scripts/local-agent/cdp.mjs'] },
  { source: 'matching.md', target: 'agent/matching.md', concern: 'library-matching', relatedCode: ['src/assets/library.js', 'src/assets/title-key.js'] },
  { source: 'catalogue-lookups.md', target: 'agent/catalogue-lookups.md', concern: 'catalogue-lookups', relatedCode: ['scripts/catalog/ephellon.js', 'src/assets/market-data.js', 'src/assets/agent-api.js'] },
  { source: 'xbox-review-lookup.md', target: 'agent/xbox-review-lookup.md', concern: 'xbox-review-lookup', relatedCode: ['docs/provenance/storefront-endpoints.md'] }
];

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function titleOf(markdown, fallback) {
  return markdown.match(/^#\s+(.+)$/m)?.[1] || fallback;
}

export function renderAgentLayer(root, distRoot) {
  const docsRoot = path.join(root, 'docs', 'agents');
  const documents = [];

  const entrySourcePath = path.join(docsRoot, 'agent-instructions.md');
  const entrySource = fs.readFileSync(entrySourcePath, 'utf8');
  writeText(path.join(distRoot, 'agent-instructions.md'), entrySource);
  documents.push({
    file: 'agent-instructions.md',
    sourcePath: 'docs/agents/agent-instructions.md',
    concern: 'entrypoint',
    title: titleOf(entrySource, 'agent-instructions.md'),
    bytes: Buffer.byteLength(entrySource),
    sha256: sha256(entrySource)
  });

  for (const document of AGENT_DOCUMENTS) {
    for (const related of document.relatedCode || []) {
      if (!fs.existsSync(path.join(root, related))) throw new Error(`Agent document ${document.source} links missing related code/doc: ${related}`);
    }
    const sourcePath = path.join(docsRoot, document.source);
    const source = fs.readFileSync(sourcePath, 'utf8');
    writeText(path.join(distRoot, document.target), source);
    documents.push({
      file: document.target,
      sourcePath: `docs/agents/${document.source}`,
      concern: document.concern,
      relatedCode: document.relatedCode,
      title: titleOf(source, document.source),
      bytes: Buffer.byteLength(source),
      sha256: sha256(source)
    });
  }

  const schemaPath = path.join(root, 'schema', 'ownership.schema.json');
  const schemaSource = fs.readFileSync(schemaPath, 'utf8');
  writeText(path.join(distRoot, 'ownership.schema.json'), schemaSource);
  const exampleSource = fs.readFileSync(path.join(root, 'schema', 'ownership.example.json'), 'utf8');
  writeText(path.join(distRoot, 'ownership.example.json'), exampleSource);
  const schemaEntry = {
    file: 'ownership.schema.json',
    sourcePath: 'schema/ownership.schema.json',
    concern: 'ownership-schema',
    title: JSON.parse(schemaSource).title || 'Ownership schema',
    bytes: Buffer.byteLength(schemaSource),
    sha256: sha256(schemaSource)
  };
  const exampleEntry = {
    file: 'ownership.example.json',
    sourcePath: 'schema/ownership.example.json',
    concern: 'ownership-example',
    title: 'Minimal ownership state example',
    bytes: Buffer.byteLength(exampleSource),
    sha256: sha256(exampleSource)
  };

  writeJsonAtomic(path.join(distRoot, 'agent', 'index.json'), {
    schemaVersion: 1,
    kind: 'bobdavies.deals/agent-layer/v1',
    purpose: 'Machine-readable index to the concise agent entrypoint, canonical ownership schema, task-specific operating documents and standalone local-agent reference material.',
    entrypoints: {
      instructions: 'agent-instructions.md',
      schema: 'ownership.schema.json',
      example: 'ownership.example.json',
      localAgentReference: 'agent/local-agent/index.json',
      llms: 'llms.txt'
    },
    documents,
    schema: schemaEntry,
    example: exampleEntry
  }, { pretty: true });

  writeText(path.join(distRoot, 'llms.txt'), `# Deals

> Static UK/GB games-deals dashboard. Deal data is public/generated; reader libraries and preferences remain client-side. User-controlled agents must not collect credentials, cookies, tokens or unrelated personal data.

## Machine entrypoints

- [Agent layer index](./agent/index.json): machine-readable resource graph for this deployment.
- [Agent instructions](./agent-instructions.md): concise task router for user-controlled agents.
- [Ownership schema](./ownership.schema.json): canonical bobdavies.deals/library/v1 import/export format.
- [Ownership example](./ownership.example.json): minimal canonical state-file shape for a local agent.
- [Local-agent reference index](./agent/local-agent/index.json): standalone Node/CDP ownership collectors, paired source-specific guides, hashes and usage constraints. These are text artifacts for local agents, not Deals browser runtime modules.
- [Data manifest](./data/manifest.json): generated content-addressed market data files, lazy offline catalogue lookup files and the thumbnail digest. Catalogue prices are stale reference data, never current sale prices.

## Browser surfaces

- [Deals](./): public deals browser; reader state is applied locally.
- [Owned library](./library/): paginated local browser view of rows marked owned, deduplicated across storefronts.
- [Settings](./settings/): CDP operating guidance, canonical state upload/download/clear tools, source status and aggregate data accounting. The upload control merges an already canonical export; newly collected evidence and larger library operations remain agent/CDP-driven.

After the page boots, prefer the formal \`window.dealsAgent\` API documented in [Browser API](./agent/browser-api.md). The page also embeds small scoped machine instructions in \`script[type="text/llms.txt"][data-agent-scope]\` blocks beside the user-visible controls they describe.
`);

  return { documents, schema: schemaEntry };
}
