#!/usr/bin/env node
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { appendJsonl, PageSession, stamp, writeJsonAtomic, abortSignalFromProcess, outputRootFromArgv, parseArgs, readJson } from './cdp.mjs';
import { countBy, summarizeNetworkRecords, titleKey } from './ownership-utils.mjs';
import { buildCheckpoint, incrementalStateBlock, mergeKeyedRows, resolveIncrementalPlan } from './incremental.mjs';

const SOURCE_URL = 'https://luna.amazon.co.uk/claims/my-collection';
const GRAPHQL_PATH = '/graphql';

const CLAIMS_QUERY = `query ClaimsContextQuery($filters: ClaimFilters, $nextToken: String, $pageSize: Int) {
  claims(filters: $filters, nextToken: $nextToken, pageSize: $pageSize) {
    claims {
      orderId
      itemId
      offerId
      itemTitle
      destinationAccountType
      orderState
      orderCreationDate
      fulfillmentInfo {
        deliveryStatus
        fulfillmentLastUpdatedDate
        __typename
      }
      item {
        id
        grantsCode
        isFGWP
        requiresLinkBeforeClaim
        isDirectEntitlement
        supportedSurfaces
        isDeepLink
        assets {
          id
          title
          platforms
          redemptionPlatforms
          claimInstructions
          thumbnailImage {
            defaultMedia {
              src1x
              src2x
              type
              __typename
            }
            __typename
          }
          cardMedia {
            defaultMedia {
              src1x
              src2x
              type
              __typename
            }
            __typename
          }
          __typename
        }
        game {
          id
          isActiveAndVisible
          assets {
            title
            publisher
            __typename
          }
          __typename
        }
        offers {
          id
          endTime
          __typename
        }
        __typename
      }
      __typename
    }
    nextToken
    __typename
  }
}`;

function logEvent(eventsFile, event) {
  const row = { at: new Date().toISOString(), ...event };
  appendJsonl(eventsFile, row);
  console.log(JSON.stringify(row));
}

function readinessExpression() {
  return `(() => {
    const text = document.body?.innerText || '';
    return {
      href: location.href,
      title: document.title,
      readyState: document.readyState,
      hasCollectionHeading: /My Collection/.test(text),
      hasClaimRows: !!document.querySelector('[data-a-target="accordion_entry"]'),
      claimRowCount: document.querySelectorAll('[data-a-target="accordion_entry"]').length,
      hasCsrfInput: !!document.querySelector('input[name="csrf-key"]')?.value,
      textPreview: text.slice(0, 500),
    };
  })()`;
}

function scanExpression({ maxPages, probePages, delayMs, pageSize, endDate, stopBeforeDate = null }) {
  return `(async()=>{
    const sleep=(ms)=>new Promise((resolve)=>setTimeout(resolve,ms));
    const options=${JSON.stringify({ maxPages, probePages, delayMs, pageSize, endDate, stopBeforeDate })};
    const query=${JSON.stringify(CLAIMS_QUERY)};
    const csrf=document.querySelector('input[name="csrf-key"]')?.value;
    if(!csrf)return {pages:[],stopReason:'missing-csrf-input',truncated:false};
    const pages=[];
    const seenTokens=new Set();
    let nextToken=null;
    let stopReason='completed';
    const limit=options.probePages||options.maxPages;
    for(let page=1;page<=limit;page++){
      const variables={filters:{endDate:options.endDate},pageSize:options.pageSize};
      if(nextToken)variables.nextToken=nextToken;
      const response=await fetch('${GRAPHQL_PATH}?nonce='+crypto.randomUUID(),{
        method:'POST',
        credentials:'same-origin',
        headers:{
          Accept:'application/json',
          'Content-Type':'application/json',
          'Client-Id':'CarboniteApp',
          'csrf-token':csrf,
          'prime-gaming-language':'en-US',
        },
        body:JSON.stringify({operationName:'ClaimsContextQuery',variables,extensions:{},query}),
      });
      const text=await response.text();
      let data=null;try{data=JSON.parse(text)}catch{}
      if(!response.ok||!data||data.errors){
        stopReason=response.ok?'graphql-error':'http-'+response.status;
        pages.push({
          page,
          status:response.status,
          length:text.length,
          parseFailure:!data,
          graphqlErrors:(data?.errors||[]).slice(0,3).map((error)=>({message:String(error.message||'').slice(0,300),classification:error.extensions?.classification||null})),
          claims:[],
          claimCount:0,
          nextTokenPresent:false,
        });
        break;
      }
      const connection=data.data?.claims||{};
      const claims=(connection.claims||[]).map((claim)=>({
        orderId:claim.orderId||null,
        itemId:claim.itemId||null,
        offerId:claim.offerId||null,
        itemTitle:claim.itemTitle||null,
        destinationAccountType:claim.destinationAccountType||null,
        destinationAccountExported:false,
        orderState:claim.orderState||null,
        orderCreationDate:claim.orderCreationDate||null,
        fulfillmentInfo:{
          deliveryStatus:claim.fulfillmentInfo?.deliveryStatus||null,
          fulfillmentLastUpdatedDate:claim.fulfillmentInfo?.fulfillmentLastUpdatedDate||null,
          claimCodeExported:false,
          deepLinkUrlExported:false,
        },
        item:claim.item||null,
      }));
      const returnedToken=connection.nextToken||null;
      pages.push({
        page,
        status:response.status,
        length:text.length,
        claimCount:claims.length,
        claims,
        nextTokenPresent:!!returnedToken,
      });
      if(options.stopBeforeDate&&claims.some((claim)=>claim.orderCreationDate&&claim.orderCreationDate<options.stopBeforeDate)){
        stopReason='reached-incremental-checkpoint';
        break;
      }
      if(!returnedToken){stopReason='no-next-token';break}
      if(seenTokens.has(returnedToken)){stopReason='repeated-next-token';break}
      seenTokens.add(returnedToken);
      nextToken=returnedToken;
      if(claims.length===0){stopReason='empty-page-with-token';break}
      if(page<limit)await sleep(options.delayMs+Math.floor(Math.random()*240));
    }
    if(!['no-next-token','empty-page-with-token','repeated-next-token'].includes(stopReason)&&stopReason==='completed')stopReason='max-pages-reached';
    return {pages,stopReason,truncated:!!options.probePages&&stopReason!=='no-next-token'};
  })()`;
}

function pagesFor(capture) {
  return capture?.result?.pages || capture?.pages || [];
}

function claimsFor(capture) {
  if (Array.isArray(capture?.mergedClaims)) return capture.mergedClaims;
  return pagesFor(capture).flatMap((page) => page.claims || []);
}

function claimKey(claim) {
  if (claim?.orderId) return `order:${claim.orderId}`;
  if (claim?.itemId) return `item:${claim.itemId}`;
  return null;
}

function uniquePush(list, value) {
  if (value != null && value !== '' && !list.includes(value)) list.push(value);
}

function claimKindGuess(claim) {
  const itemTitle = claim.itemTitle || claim.item?.assets?.title || '';
  const gameTitle = claim.item?.game?.assets?.title || '';
  if (!claim.item?.game) return 'unclassified-claim-item';
  if (itemTitle && gameTitle && titleKey(itemTitle) === titleKey(gameTitle)) return 'game-associated-full-title-claim';
  return 'game-associated-item-claim';
}

export function normalizeLunaCapture(capture, { capturedAt = null, claimsOverride = null, scanMode = 'full' } = {}) {
  const pages = pagesFor(capture);
  const scannedClaims = pages.flatMap((page) => page.claims || []);
  const claims = claimsOverride || scannedClaims;
  const warnings = [];
  const stopReason = capture?.result?.stopReason || capture?.stopReason || null;
  const completeStopReasons = new Set(['no-next-token', 'empty-page', 'empty-page-with-token', 'reached-incremental-checkpoint']);
  if (!completeStopReasons.has(stopReason) && stopReason !== 'normalized-from-input') {
    warnings.push({ type: 'luna-scan-incomplete', stopReason });
  }
  if (capture?.result?.truncated || capture?.truncated) warnings.push({ type: 'probe-truncated' });
  for (const page of pages) {
    if (page.parseFailure || page.graphqlErrors?.length || (page.status && page.status >= 400)) {
      warnings.push({ type: 'luna-page-error', page: page.page, status: page.status || null, errors: page.graphqlErrors || [] });
    }
  }

  const byKey = new Map();
  let titleOnlyRows = 0;
  for (const claim of claims) {
    if (!claim?.itemTitle) continue;
    const key = claim.itemId ? `item:${claim.itemId}` : (claim.orderId ? `order:${claim.orderId}` : `title:${titleKey(claim.itemTitle)}`);
    if (!claim.itemId) titleOnlyRows += 1;
    if (!byKey.has(key)) {
      byKey.set(key, {
        source: 'amazon-luna',
        sourceId: claim.itemId || null,
        title: claim.itemTitle,
        claimed: true,
        ownershipEvidence: 'amazon-luna-successful-claim',
        storeUrl: null,
        platform: {
          orderIds: [],
          offerIds: [],
          gameIds: [],
          publishers: [],
          destinationAccountTypes: [],
          redemptionPlatforms: [],
          platforms: [],
          supportedSurfaces: [],
          claimCount: 0,
          firstClaimedAt: null,
          lastClaimedAt: null,
          gameTitle: claim.item?.game?.assets?.title || null,
          gameActiveAndVisible: claim.item?.game?.isActiveAndVisible ?? null,
          claimKindGuess: claimKindGuess(claim),
          grantsCode: claim.item?.grantsCode ?? null,
          isFGWP: claim.item?.isFGWP ?? null,
          requiresLinkBeforeClaim: claim.item?.requiresLinkBeforeClaim ?? null,
          isDirectEntitlement: claim.item?.isDirectEntitlement ?? null,
          isDeepLink: claim.item?.isDeepLink ?? null,
          imageUrl: claim.item?.assets?.cardMedia?.defaultMedia?.src1x || claim.item?.assets?.thumbnailImage?.defaultMedia?.src1x || null,
          claimInstructions: claim.item?.assets?.claimInstructions || null,
          accessPersistence: 'not-verified-by-claims-surface',
          externalLibraryDelivery: false,
          amazonGamesAppDelivery: false,
        },
        evidenceClaims: [],
      });
    }
    const row = byKey.get(key);
    const platform = row.platform;
    platform.claimCount += 1;
    uniquePush(platform.orderIds, claim.orderId);
    uniquePush(platform.offerIds, claim.offerId);
    uniquePush(platform.gameIds, claim.item?.game?.id || null);
    uniquePush(platform.publishers, claim.item?.game?.assets?.publisher || null);
    uniquePush(platform.destinationAccountTypes, claim.destinationAccountType || 'none');
    for (const value of claim.item?.assets?.redemptionPlatforms || []) uniquePush(platform.redemptionPlatforms, value);
    for (const value of claim.item?.assets?.platforms || []) uniquePush(platform.platforms, value);
    for (const value of claim.item?.supportedSurfaces || []) uniquePush(platform.supportedSurfaces, value);
    if (claim.orderCreationDate) {
      if (!platform.firstClaimedAt || claim.orderCreationDate < platform.firstClaimedAt) platform.firstClaimedAt = claim.orderCreationDate;
      if (!platform.lastClaimedAt || claim.orderCreationDate > platform.lastClaimedAt) platform.lastClaimedAt = claim.orderCreationDate;
    }
    platform.externalLibraryDelivery = platform.externalLibraryDelivery || (claim.destinationAccountType != null && claim.destinationAccountType !== 'AMAZON')
      || (claim.item?.assets?.redemptionPlatforms || []).some((value) => value && value !== 'AMAZON_GAMES_APP');
    platform.amazonGamesAppDelivery = platform.amazonGamesAppDelivery || (claim.item?.assets?.redemptionPlatforms || []).includes('AMAZON_GAMES_APP');
    row.evidenceClaims.push({
      orderId: claim.orderId || null,
      offerId: claim.offerId || null,
      claimedAt: claim.orderCreationDate || null,
      orderState: claim.orderState || null,
      deliveryStatus: claim.fulfillmentInfo?.deliveryStatus || null,
      fulfillmentLastUpdatedAt: claim.fulfillmentInfo?.fulfillmentLastUpdatedDate || null,
      destinationAccountType: claim.destinationAccountType || null,
      redemptionPlatforms: claim.item?.assets?.redemptionPlatforms || [],
      claimCodeExported: false,
      deepLinkUrlExported: false,
    });
  }
  const items = [...byKey.values()].map((row) => ({
    ...row,
    platform: {
      ...row.platform,
      orderIds: row.platform.orderIds.sort(),
      offerIds: row.platform.offerIds.sort(),
      gameIds: row.platform.gameIds.sort(),
      publishers: row.platform.publishers.sort(),
      destinationAccountTypes: row.platform.destinationAccountTypes.sort(),
      redemptionPlatforms: row.platform.redemptionPlatforms.sort(),
      platforms: row.platform.platforms.sort(),
      supportedSurfaces: row.platform.supportedSurfaces.sort(),
    },
  })).sort((a, b) => a.title.localeCompare(b.title));
  const dates = claims.map((claim) => claim.orderCreationDate).filter(Boolean).sort();
  const validation = {
    pages: pages.length,
    scanMode,
    scannedClaims: scannedClaims.length,
    claims: claims.length,
    uniqueOrderIds: new Set(claims.map((claim) => claim.orderId).filter(Boolean)).size,
    uniqueItemIds: new Set(items.map((item) => item.sourceId).filter(Boolean)).size,
    ownershipRows: items.length,
    titleOnlyRows,
    duplicateItemRows: claims.length - items.length,
    orderStateCounts: countBy(claims, (claim) => claim.orderState || 'unknown'),
    deliveryStatusCounts: countBy(claims, (claim) => claim.fulfillmentInfo?.deliveryStatus || 'unknown'),
    destinationAccountTypeCounts: countBy(claims, (claim) => claim.destinationAccountType || 'none'),
    redemptionPlatformCounts: countBy(claims.flatMap((claim) => claim.item?.assets?.redemptionPlatforms || []), (value) => value || 'unknown'),
    platformCounts: countBy(claims.flatMap((claim) => claim.item?.assets?.platforms || []), (value) => value || 'unknown'),
    grantsCodeRows: claims.filter((claim) => claim.item?.grantsCode).length,
    directEntitlementRows: claims.filter((claim) => claim.item?.isDirectEntitlement).length,
    fgwpRows: claims.filter((claim) => claim.item?.isFGWP).length,
    gameLinkedRows: claims.filter((claim) => claim.item?.game?.id).length,
    oldestClaimAt: dates[0] || null,
    newestClaimAt: dates.at(-1) || null,
    stopReason,
    complete: pages.length > 0
      && completeStopReasons.has(stopReason)
      && !warnings.some((warning) => warning.type === 'luna-page-error' || warning.type === 'probe-truncated'),
  };
  warnings.push({
    type: 'access-persistence-not-verified',
    detail: 'The Luna claims surface proves successful Prime/Twitch/Luna claim events and delivery/redemption routing at the time of collection. It is not a live entitlement ledger and does not verify whether access persists after subscription changes. External Epic/GOG/Blizzard-style deliveries should be cross-checked against those storefront libraries; Amazon Games App direct entitlements should remain explicitly caveated.',
  });
  warnings.push({
    type: 'claim-content-types-heterogeneous',
    detail: 'The collection includes games, redeemable codes and in-game content. The lean collector intentionally does not export claim codes, destination account names or deep links; downstream ownership import must not treat in-game content as ownership of the base game.',
  });
  return {
    schemaVersion: 1,
    source: 'amazon-luna-claims',
    capturedAt: capturedAt || capture?.finishedAt || capture?.capturedAt || new Date().toISOString(),
    sourceUrl: SOURCE_URL,
    collectionMethod: capture?.collectionMethod || 'brave-cdp-existing-tab-luna-claims-graphql-lean',
    endpoint: `${GRAPHQL_PATH}?nonce=<random>`,
    coverage: {
      ...validation,
      notes: [
        'The My Collection page is a React/GraphQL surface. Its year dropdown is a reverse-chronological entry point: selecting a year sends an endDate cutoff, then nextToken pagination continues backwards across earlier years.',
        'The collector uses a lean ClaimsContextQuery projection inside the existing page, beginning at a future January 1 cutoff and following nextToken serially until the token is absent or an empty page is reached. ClaimFilters accepts endDate for this use; a startDate field was probed and rejected by the schema, so incremental scans cannot ask the server for only new rows. They instead scan newest-first and stop after overlapping the checkpoint timestamp. The API can return a non-empty-looking continuation token even for an empty/exhausted page, so an empty successful page is terminal evidence. It does not export opaque nextToken values, CSRF tokens, destination account names, claim codes or deep links.',
        'Claims expose exact amzn1.pg.order/item/offer/game IDs, order date/state, delivery status, destinationAccountType, redemptionPlatforms, PC platform flags, publisher and images.',
        'The surface is claim evidence, not a current entitlement ledger. Preserve destination/redemption routing and access-persistence uncertainty rather than flattening everything into durable ownership.',
      ],
    },
    validation,
    items,
    warnings,
  };
}

function defaultEndDate() {
  return `${new Date().getUTCFullYear() + 1}-01-01T00:00:00Z`;
}

async function collectLive({ args, runId, eventsFile, incrementalPlan }) {
  const maxPages = Number(args.get('max-pages') || 200);
  const probePages = Number(args.get('probe-pages') || 0);
  const delayMs = Number(args.get('delay-ms') || 360);
  const pageSize = Number(args.get('page-size') || 30);
  const endDate = args.get('end-date') || defaultEndDate();
  const stopBeforeDate = incrementalPlan?.mode === 'incremental' ? incrementalPlan.checkpoint?.newestObservedAt || null : null;
  const interrupted = abortSignalFromProcess('luna-claims-collector');
  const session = await PageSession.open(args.get('match') || 'luna.amazon.co.uk/claims/my-collection');
  await session.enableNetwork({ maxEvents: 3000 });
  logEvent(eventsFile, { event: 'started', target: { id: session.target.id, url: session.target.url }, maxPages, probePages, pageSize });
  const readiness = await session.evaluate(readinessExpression());
  logEvent(eventsFile, { event: 'readiness', ...readiness, textPreview: undefined });
  if (!readiness.hasCollectionHeading || (!readiness.hasClaimRows && !readiness.hasCsrfInput)) {
    session.close();
    throw new Error('Luna My Collection page is not rendered in the matched existing tab; open the signed-in collection page first');
  }
  const raw = {
    schemaVersion: 1,
    source: 'amazon-luna-claims',
    runId,
    startedAt: new Date().toISOString(),
    target: { id: session.target.id, title: session.target.title, url: session.target.url },
    collectionMethod: 'brave-cdp-existing-tab-luna-claims-graphql-lean',
    endpoint: `${GRAPHQL_PATH}?nonce=<random>`,
    endDate,
    readiness: { ...readiness, textPreview: undefined },
    result: null,
    warnings: [],
    network: null,
    networkRecords: [],
    finishedAt: null,
    stoppedReason: 'completed',
  };
  if (interrupted()) raw.stoppedReason = 'interrupted-before-scan';
  else raw.result = await session.evaluate(scanExpression({ maxPages, probePages, delayMs, pageSize, endDate, stopBeforeDate }), Math.max(60000, (maxPages + 10) * 1200));
  raw.finishedAt = new Date().toISOString();
  raw.stoppedReason = raw.result?.stopReason || raw.stoppedReason;
  const records = session.exportNetworkRecords();
  raw.network = summarizeNetworkRecords(records, /luna\.amazon\.[a-z.]+|media-amazon\.com/i);
  raw.networkRecords = records;
  session.close();
  return raw;
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const outputRoot = outputRootFromArgv(argv);
  const runId = stamp();
  const rawFile = `${outputRoot}/raw/amazon-luna-claims-${runId}.json`;
  const dataFile = `${outputRoot}/data/amazon-luna-claims.json`;
  const stateFile = `${outputRoot}/state/amazon-luna-claims-state.json`;
  const eventsFile = `${outputRoot}/reports/amazon-luna-claims-events.jsonl`;
  const usingInput = !!args.get('input');
  const incrementalPlan = usingInput
    ? { requested: false, mode: 'full', checkpoint: null, previous: { state: null, checkpoint: null }, fallbackReason: 'normalizing-input-file' }
    : resolveIncrementalPlan({ args, stateFile });
  let previousClaims = [];
  if (incrementalPlan.mode === 'incremental') {
    previousClaims = claimsFor(readJson(incrementalPlan.previous.state?.rawFile, null));
    if (!previousClaims.length) {
      incrementalPlan.mode = 'full';
      incrementalPlan.fallbackReason = 'previous-evidence-missing';
    }
  }
  let raw;
  if (usingInput) {
    raw = readJson(args.get('input'));
    if (!raw) throw new Error(`Could not read Luna capture input: ${args.get('input')}`);
    raw = { ...raw, runId: raw.runId || runId, stoppedReason: raw.stoppedReason || 'normalized-from-input' };
  } else {
    raw = await collectLive({ args, runId, eventsFile, incrementalPlan });
  }

  const scannedClaims = claimsFor(raw);
  let merge = null;
  let claimsForNormalization = null;
  if (incrementalPlan.mode === 'incremental') {
    merge = mergeKeyedRows(scannedClaims, previousClaims, claimKey);
    claimsForNormalization = merge.rows;
  }

  const normalized = normalizeLunaCapture(raw, {
    capturedAt: raw.finishedAt || raw.capturedAt,
    claimsOverride: claimsForNormalization,
    scanMode: incrementalPlan.mode,
  });
  const checkpoint = buildCheckpoint({
    source: 'amazon-luna-claims',
    scanMode: incrementalPlan.mode,
    rows: claimsForNormalization || scannedClaims,
    keyOf: claimKey,
    titleOf: (claim) => claim.itemTitle || claim.item?.assets?.title || null,
    timeOf: (claim) => claim.orderCreationDate || null,
    ordering: {
      field: 'orderCreationDate',
      direction: 'descending',
      parameter: 'filters.endDate plus nextToken; ClaimFilters does not define startDate',
      reliability: 'observed-graphql-order',
      stopRule: 'scan newest-first until a row older than checkpoint.newestObservedAt is reached; equal-time rows are rescanned as overlap',
    },
    previousCheckpoint: incrementalPlan.checkpoint,
    mergedRowCount: merge?.mergedRows ?? scannedClaims.length,
    stopReason: raw.result?.stopReason || raw.stoppedReason || null,
    notes: ['Incremental scans detect newly claimed rows and refresh overlap. They do not prove continuing entitlement/access persistence; periodic full scans and external-library cross-checks remain necessary.'],
  });
  normalized.coverage.incremental = {
    mode: incrementalPlan.mode,
    requested: incrementalPlan.requested,
    fallbackReason: incrementalPlan.fallbackReason,
    merge,
    checkpoint,
  };
  raw.validation = normalized.validation;
  if (merge) {
    raw.scanEvidence = {
      scanMode: incrementalPlan.mode,
      scannedClaims: scannedClaims.length,
      previousClaims: merge.previousRows,
      overlapClaims: merge.overlapRows,
      mergedClaims: merge.mergedRows,
    };
    raw.mergedClaims = merge.rows;
  }
  writeJsonAtomic(rawFile, raw);
  writeJsonAtomic(dataFile, normalized);
  writeJsonAtomic(stateFile, {
    status: normalized.validation.complete ? 'complete' : 'incomplete',
    runId,
    updatedAt: normalized.capturedAt,
    rawFile,
    dataFile,
    validation: normalized.validation,
    incremental: incrementalStateBlock({
      plan: incrementalPlan,
      checkpoint,
      merge,
      implementation: 'filters.endDate + nextToken; stop on first orderCreationDate older than checkpoint.newestObservedAt',
    }),
  });
  logEvent(eventsFile, { event: 'finished', validation: normalized.validation, rawFile, dataFile });
  if (!normalized.validation.complete) process.exitCode = 2;
}

const isDirect = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirect) await main();
