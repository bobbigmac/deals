import path from 'node:path';
import { writeJsonAtomic } from '../cache/io.js';
import fs from 'node:fs';

export const ownershipSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://bobbigmac.github.io/deals/ownership.schema.json',
  title: 'Deals reader library state',
  type: 'object',
  required: ['schema', 'items'],
  properties: {
    schema: { const: 'bobdavies.deals/library/v1' },
    generatedAt: { type: 'string', format: 'date-time' },
    agent: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        version: { type: 'string' }
      },
      additionalProperties: true
    },
    items: {
      type: 'array',
      items: { $ref: '#/$defs/item' }
    },
    preferences: {
      type: 'array',
      items: { $ref: '#/$defs/item' }
    }
  },
  additionalProperties: true,
  $defs: {
    item: {
      type: 'object',
      required: ['store', 'state'],
      anyOf: [{ required: ['id'] }, { required: ['title'] }],
      properties: {
        store: { type: 'string', examples: ['xbox', 'steam', 'playstation', 'nintendo', 'google-play'] },
        id: { type: 'string' },
        title: { type: 'string' },
        state: { enum: ['owned', 'subscription', 'wishlist', 'ignored', 'watch'] },
        confidence: { enum: ['exact-id', 'store-title', 'cross-title', 'manual', 'uncertain'] },
        aliases: { type: 'array', items: { type: 'string' } },
        evidence: {
          type: 'object',
          properties: {
            type: { type: 'string' },
            detail: { type: 'string' }
          },
          additionalProperties: true
        },
        updatedAt: { type: 'string', format: 'date-time' }
      },
      additionalProperties: true
    }
  }
};

export const agentInstructions = `# Deals library export instructions for user-controlled agents

This static site accepts a reader-owned library state file. The site does not provide account access, does not need credentials, and does not upload the resulting state. Your job as the user's agent is to inspect evidence the user has explicitly asked you to use on their own machine/browser, produce the canonical state file, and then either give the user the file or inject it into an already open Deals page through CDP.

## Canonical output

Write JSON with this top-level shape:

\`\`\`json
{
  "schema": "bobdavies.deals/library/v1",
  "generatedAt": "2026-12-10T04:00:00.000Z",
  "agent": { "name": "your-agent-name", "version": "1" },
  "items": [
    {
      "store": "steam",
      "id": "1091500",
      "title": "Cyberpunk 2077",
      "state": "owned",
      "confidence": "exact-id",
      "evidence": { "type": "local-steamapps", "detail": "steamapps/appmanifest_1091500.acf" }
    }
  ],
  "preferences": []
}
\`\`\`

Rules:

- Every item needs \`store\`, \`state\`, and at least one of \`id\` or \`title\`.
- Valid states: \`owned\`, \`subscription\`, \`wishlist\`, \`ignored\`, \`watch\`.
- Prefer exact storefront IDs. Use title-only entries when IDs are unavailable and mark confidence accordingly.
- Do not include cookies, tokens, credentials, email addresses or unrelated personal data.
- Installed software is evidence of installation, not always proof of purchase. Use \`evidence.type\` accurately.
- Do not mark subscription access as permanent ownership. Use \`subscription\`.

## Useful evidence by store

- Steam: local \`steamapps/appmanifest_*.acf\` files and \`libraryfolders.vdf\`. App IDs map directly to Steam IDs.
- Xbox PC: installed Xbox/Microsoft Store package state or XboxGames folders can provide package/title evidence. Xbox catalogue IDs may not be locally visible, so title-only entries are acceptable.
- Google Play: Android package inventories or user-approved Google export data. Package IDs map directly to Play Store IDs.
- PlayStation/Nintendo: use user-approved exports or manually confirmed lists. Title-only entries are often the only available evidence.

## Offline catalogue lookups

\`data/manifest.json\` may list lazy catalogue artifacts under \`data/catalog/\`. These are compact ID/title/platform lookups derived from public store-listing snapshots. They are reference data, not current price data:

- use them to resolve a title-only Xbox/PlayStation/Nintendo row to candidate storefront IDs;
- do not treat their upstream prices as current;
- if an ID is absent, report that the offline catalogue did not know it and use live storefront/search evidence only when the user asks;
- exact live sale data remains in the market JSON files.

Useful live detail lookup for one modern Xbox product ID:

\`\`\`text
https://displaycatalog.mp.microsoft.com/v7.0/products?actionFilter=Browse&bigIds={PRODUCT_ID}&market=GB&languages=en-GB&fieldsTemplate=details
\`\`\`

Fetch one or a small batch as needed. Do not bulk refresh the whole catalogue from a client-side agent.

## Xbox review lookup as needed

When the user asks for review context around one Xbox product, the public Xbox web-store endpoint documented by the companion review investigation is:

\`\`\`text
GET https://emerald.xboxservices.com/xboxcomfd/ratingsandreviews/summaryandreviews/{PRODUCT_ID}?locale=en-GB&orderBy=MostRecent&itemCount=25&starFilter=NoFilter
ms-cv: AAAAAAAAAAAAAAAAAAAAAA.1
x-ms-api-version: 1.0
\`\`\`

Pagination uses response header \`x-ms-ct\`; send that value back as the \`x-ms-ct\` request header. \`ratingsSummary.totalRatingsCount\` includes ratings without written review text, while \`totalReviews\` is the written-review count exposed by the endpoint. Do not bulk crawl reviews for the deals site. Fetch one game only when the user explicitly wants that context, pace requests, and do not copy cookies or authorization headers.

## Import methods

### File import

Tell the user where you wrote the canonical JSON file. They can import it at the site's Library import page.

### CDP injection

If the user has opened the Deals site in a browser controlled through the Chrome DevTools Protocol, use \`Runtime.evaluate\` in that page. The page exposes \`window.dealsLibrary\` after boot:

\`\`\`js
window.dealsLibrary.importState(objectOrJsonText, { source: 'cdp', merge: true })
window.dealsLibrary.exportState()
window.dealsLibrary.clearState()
window.dealsLibrary.summary()
\`\`\`

When passing JSON as text through a CDP expression, stringify twice:

\`\`\`js
const expression = \`window.dealsLibrary.importState(\${JSON.stringify(JSON.stringify(libraryDocument))}, { source: 'cdp', merge: true })\`;
\`\`\`

The return value is a summary containing import/match counts and rejected rows. Inspect it and report failures to the user instead of assuming success.

## Matching behaviour

1. Exact \`store\` + \`id\` is the strongest match.
2. Exact \`store\` + normalized title is next.
3. Cross-store title matches are lower confidence and should not silently hide items.
4. Manual actions in the browser outrank generated low-confidence matches.
`;

export function renderMiscFiles(distRoot) {
  writeJsonAtomic(path.join(distRoot, 'ownership.schema.json'), ownershipSchema, { pretty: true });
  fs.writeFileSync(path.join(distRoot, 'agent-instructions.md'), agentInstructions);
  fs.writeFileSync(path.join(distRoot, 'llms.txt'), `# Deals\n\nUser-controlled agents should read ./agent-instructions.md before creating or injecting library state. The canonical schema is ./ownership.schema.json. Lazy store-catalogue lookup files are listed in ./data/manifest.json; they are reference IDs/titles, not price data.\n`);
  fs.writeFileSync(path.join(distRoot, 'robots.txt'), `User-agent: *\nAllow: /\n`);
  fs.writeFileSync(path.join(distRoot, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://bobbigmac.github.io/deals/</loc></url>\n  <url><loc>https://bobbigmac.github.io/deals/library/</loc></url>\n</urlset>\n`);
}
