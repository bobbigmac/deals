import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseGooglePlayCollection, parseGooglePlayClusterSaleRows, parseGooglePlayCurrentDetail, parseGooglePlayDetail, parseGooglePlaySaleEnd, parseGooglePlayStructuredOffer, parsePlayStoreSalesProducts } from '../scripts/sources/google-play.js';
import { parseSteamResults } from '../scripts/sources/steam.js';
import { isDiscountedOffer, makeOffer, makePrice } from '../scripts/sources/normalize.js';
import { parseLibraryInput, titleKey, matchLibrary, mergeEntries } from '../src/assets/library.js';
import { ownershipTitleKey } from '../src/assets/title-key.js';
import { normalizeEphellonEntries } from '../scripts/catalog/ephellon.js';
import { buildCatalogIndex, resolveCatalogTitle } from '../src/assets/agent-api.js';

test('Google Play collection parser extracts sale card fields', () => {
  const html = `<div class="ULeU3b" role="listitem"><a class="Si6A0c Gy4nib" href="/store/apps/details?id=com.example.game"><img src="https://example.com/icon.png" class="T75of stzEZd" alt="Thumbnail image"><span class="sT93pb DdYX5 OnEJge ">Example Game</span><span class="sT93pb w2kbF ">Action</span><span class="W0agu">75% off</span><span class="sT93pb JUF8md ePXqnb">£4.79</span><span class="sT93pb w2kbF Q64Ric">£1.20</span></a></div>`;
  const items = parseGooglePlayCollection(html);
  assert.equal(items.length, 1);
  assert.equal(items[0].sourceId, 'com.example.game');
  assert.equal(items[0].offers[0].price.currentMinor, 120);
  assert.equal(items[0].offers[0].price.originalMinor, 479);
});

test('Google Play cluster parser keeps only explicit sale rows as candidates', () => {
  const html = `<div class="ULeU3b" role="listitem"><a href="/store/apps/details?id=com.example.sale"><img src="https://example.com/icon.png" class="T75of etjhNc"><div class="Epkrse ">Sale Game</div><span aria-label="Was £3.39, now reduced to £1.70"><span>£3.39</span><span>£1.70</span></span></a></div><div class="ULeU3b" role="listitem"><a href="/store/apps/details?id=com.example.full"><div class="Epkrse ">Full Price Game</div><span class="VfPpfd VixbEe"><span>£8.99</span></span></a></div>`;
  const rows = parseGooglePlayClusterSaleRows(html);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].packageId, 'com.example.sale');
  assert.equal(rows[0].title, 'Sale Game');
  assert.equal(rows[0].saleLabel, 'Was £3.39, now reduced to £1.70');
});

test('PlayStoreSales product parser extracts discovery package IDs without treating USD as GBP', () => {
  const rows = parsePlayStoreSalesProducts([
    {
      id: 40022,
      name: 'Earthlings Beware!',
      slug: 'earthlings-beware',
      permalink: 'https://playstoresales.com/app/earthlings-beware/',
      on_sale: true,
      prices: { price: '45', regular_price: '299', sale_price: '45', currency_code: 'USD' },
      images: [{ thumbnail: 'https://example.com/thumb.jpg' }],
      categories: [{ name: 'Casual' }],
      tags: [{ name: 'Play Pass' }],
      add_to_cart: { url: 'https://play.google.com/store/apps/details?id=com.example.earthlings' }
    }
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].packageId, 'com.example.earthlings');
  assert.equal(rows[0].usdRegularMinor, 299);
  assert.equal(rows[0].usdSaleMinor, 45);
  assert.equal(rows[0].categories[0], 'Casual');
});

test('Google Play detail parser extracts verified GB sale price and expiry', () => {
  const html = `<button aria-label="Was £2.29, now reduced to £0.34 Buy"><span>£2.29</span> £0.34 Buy</button><div><span><span class="Rn9Ol"><span>85% off</span><span>•</span>Offer ends 22/12/2026, 23:59</span></span></div><script type="application/ld+json">{"@type":"SoftwareApplication","name":"Earthlings Beware!","applicationCategory":"GAME_ARCADE","image":"https://example.com/icon.png","author":{"name":"Marconi Loures"},"offers":[{"price":"0.34","priceCurrency":"GBP"}]}</script>`;
  const detail = parseGooglePlayDetail(html, 'com.example.earthlings');
  assert.equal(detail.title, 'Earthlings Beware!');
  assert.equal(detail.currentMinor, 34);
  assert.equal(detail.originalMinor, 229);
  assert.equal(detail.discountPercent, 85);
  assert.equal(detail.endsAt, '2026-12-22T23:59:00.000Z');
});

test('Google Play structured offer parser verifies the main app offer without using related-app sales', () => {
  const relatedSale = '[[2250000,"GBP","£2.25"],[7490000,"GBP","£7.49"],null,[70,null,null,"70% off"]],null,[null,"Buy"],null,2,[null,null,null,null,null,[null,null,"https://play.google.com/store/apps/details?id\\u003dcom.example.related\\u0026rdid\\u003dcom.example.related\\u0026feature\\u003dmd\\u0026offerId"]],null,["CAE\\u003d"],null,null,null,null,null,[[1797292799],"Sale ends in 4 days","Offer ends 14/12/2026, 23:59"]';
  const mainSale = '[[340000,"GBP","£0.34"],[2290000,"GBP","£2.29"],null,[85,null,null,"85% off"]],null,[null,"Buy"],null,2,[null,null,null,null,null,[null,null,"https://play.google.com/store/apps/details?id\\u003dcom.example.sale\\u0026rdid\\u003dcom.example.sale\\u0026feature\\u003dmd\\u0026offerId"]],null,["CAE\\u003d"],null,null,null,null,null,[[1797983999],"Sale ends in 12 days","Offer ends 22/12/2026, 23:59"]';
  const jsonLd = '<script type="application/ld+json">{"@type":"SoftwareApplication","name":"Structured Sale","offers":[{"price":"0.34","priceCurrency":"GBP"}]}</script>';
  const detail = parseGooglePlayDetail(`${relatedSale}${mainSale}${jsonLd}`, 'com.example.sale');
  assert.equal(detail.currentMinor, 34);
  assert.equal(detail.originalMinor, 229);
  assert.equal(detail.discountPercent, 85);
  assert.equal(detail.endsAt, '2026-12-22T23:59:00.000Z');
  assert.equal(detail.evidence, 'structured-offer');

  const mainFullPrice = '[[5990000,"GBP","£5.99"]],null,[null,"Buy"],null,2,[null,null,null,null,null,[null,null,"https://play.google.com/store/apps/details?id\\u003dcom.example.full\\u0026rdid\\u003dcom.example.full\\u0026feature\\u003dmd\\u0026offerId"]]';
  assert.equal(parseGooglePlayDetail(`${relatedSale}${mainFullPrice}${jsonLd}`, 'com.example.full'), null);

  const freeSale = '[[0,"GBP","£0.00"],[1390000,"GBP","£1.39"],1,[100,null,null,"100% off"]],null,[null,"Buy"],null,1,[null,null,null,null,null,[null,null,"https://play.google.com/store/apps/details?id\\u003dcom.example.free\\u0026rdid\\u003dcom.example.free\\u0026feature\\u003dmd\\u0026offerId"]],null,["CAE\\u003d"],null,null,null,null,null,[[1797206399],"Sale ends in 3 days","Offer ends 13/12/2026, 23:59"]';
  const structured = parseGooglePlayStructuredOffer(freeSale, 'com.example.free');
  assert.equal(structured.currentMicros, 0);
  assert.equal(structured.originalMicros, 1390000);
  assert.equal(structured.discountPercent, 100);
});

test('Google Play detail parser accepts a verified free sale but rejects non-sales', () => {
  const freeHtml = `<button aria-label="Was £1.39, now reduced to Install">Install</button><span><span class="Rn9Ol"><span>100% off</span><span>•</span>Offer ends 13/12/2026, 23:59</span></span><script type="application/ld+json">{"@type":"SoftwareApplication","name":"Minesweeper Pro","offers":[{"price":"0","priceCurrency":"GBP"}]}</script>`;
  const free = parseGooglePlayDetail(freeHtml, 'com.example.free');
  assert.equal(free.currentMinor, 0);
  assert.equal(free.originalMinor, 139);
  assert.equal(free.discountPercent, 100);

  const notOnSale = `<button aria-label="£2.29 Buy">£2.29 Buy</button><script type="application/ld+json">{"@type":"SoftwareApplication","name":"Full Price","offers":[{"price":"2.29","priceCurrency":"GBP"}]}</script>`;
  assert.equal(parseGooglePlayDetail(notOnSale, 'com.example.fullprice'), null);
});

test('Google Play current-detail parser verifies exact UK price even without a markdown', () => {
  const priceBlock = '[[10190000,"GBP","£10.19"]],null,[null,"Buy"],null,2,[null,null,null,null,null,[null,null,"https://play.google.com/store/apps/details?id\\u003dcom.example.drop\\u0026rdid\\u003dcom.example.drop\\u0026feature\\u003dmd\\u0026offerId"]]';
  const jsonLd = '<script type="application/ld+json">{"@type":"SoftwareApplication","name":"Observed Price Drop","applicationCategory":"GAME_ACTION","image":"https://example.com/icon.png","author":{"name":"Example Dev"},"offers":[{"price":"10.19","priceCurrency":"GBP"}]}</script>';
  const detail = parseGooglePlayCurrentDetail(`${priceBlock}${jsonLd}`, 'com.example.drop');
  assert.equal(detail.title, 'Observed Price Drop');
  assert.equal(detail.currentMinor, 1019);
  assert.equal(detail.evidence, 'structured-current-price');

  const freeBlock = '[[0,"GBP",""]],null,[null,"Buy"],null,1,[null,null,null,null,null,[null,null,"https://play.google.com/store/apps/details?id\\u003dcom.example.free\\u0026rdid\\u003dcom.example.free\\u0026feature\\u003dmd\\u0026offerId"]]';
  const free = parseGooglePlayCurrentDetail(`${freeBlock}${jsonLd}`, 'com.example.free');
  assert.equal(free.currentMinor, 0);
});

test('explicit upstream discount evidence can make a current-only price a deal without inventing a UK original', () => {
  const offer = makeOffer({
    offerKind: 'price-drop',
    price: makePrice({
      currency: 'GBP',
      current: 10.19,
      original: null,
      discountPercent: 57,
      discountBasis: 'playstoresales-usd-price-pair',
      priceType: 'price-drop',
      upstream: { source: 'playstoresales', currency: 'USD', currentMinor: 989, regularMinor: 2299 }
    })
  });
  assert.equal(isDiscountedOffer(offer), true);
  assert.equal(offer.price.originalMinor, null);
  assert.equal(offer.price.discountPercent, 57);
  assert.equal(offer.price.upstream.currentMinor, 989);
});

test('Google Play sale end parsing uses Europe/London local time', () => {
  assert.equal(parseGooglePlaySaleEnd('Offer ends 22/12/2026, 23:59'), '2026-12-22T23:59:00.000Z');
  assert.equal(parseGooglePlaySaleEnd('Offer ends 22/06/2026, 23:59'), '2026-06-22T22:59:00.000Z');
});

test('Steam parser extracts sale rows from results_html', () => {
  const html = `<a href="https://store.steampowered.com/app/1091500/Cyberpunk_2077/?snr=test" data-ds-appid="1091500" class="search_result_row"><div class="search_capsule"><img src="https://example.com/capsule.jpg" ></div><span class="title">Cyberpunk 2077</span><span class="platform_img win"></span><div class="discount_block search_discount_block" data-price-final="1499" data-discount="70"><div class="discount_pct">-70%</div><div class="discount_original_price">£49.99</div><div class="discount_final_price">£14.99</div></div></a>`;
  const items = parseSteamResults(html);
  assert.equal(items.length, 1);
  assert.equal(items[0].sourceId, '1091500');
  assert.equal(items[0].offers[0].price.currentMinor, 1499);
  assert.equal(items[0].url, 'https://store.steampowered.com/app/1091500/Cyberpunk_2077');
  assert.deepEqual(items[0].platforms, ['Windows']);
});

test('only small discovery JSON revalidates while content-addressed payloads use normal cache', () => {
  const dataSource = fs.readFileSync(new URL('../src/assets/market-data.js', import.meta.url), 'utf8');
  const agentSource = fs.readFileSync(new URL('../src/assets/agent-api.js', import.meta.url), 'utf8');
  assert.match(dataSource, /fetchDataJson\('manifest\.json', \{ cache: 'no-cache' \}\)/);
  assert.match(dataSource, /fetch\(new URL\(file, DATA_BASE\), options\)/);
  assert.match(agentSource, /fetch\(url, options\)/);
});

test('library input accepts canonical JSON arrays, CSV and newline text', () => {
  assert.equal(parseLibraryInput('[{"store":"steam","id":"1","state":"owned"}]').length, 1);
  const csv = parseLibraryInput('store,id,title,state\nsteam,1091500,Cyberpunk 2077,owned\n');
  assert.equal(csv[0].id, '1091500');
  const lines = parseLibraryInput('steam:1091500:Cyberpunk 2077\nxbox:BX3M8L83BBRW:Cyberpunk 2077:owned');
  assert.equal(lines.length, 2);
  assert.equal(lines[1].state, 'owned');
});

test('library merge preserves first ingestion time when rows are reimported', () => {
  const existing = [{ store: 'steam', id: '1', title: 'Game', state: 'owned', confidence: 'exact-id', importedAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' }];
  const incoming = [{ store: 'steam', id: '1', title: 'Game', state: 'owned', confidence: 'exact-id', importedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }];
  assert.equal(mergeEntries(existing, incoming).entries[0].importedAt, '2025-01-01T00:00:00.000Z');
});

test('title keys remove compatibility trademark characters consistently', () => {
  assert.equal(titleKey('EA SPORTS™ College Football 27'), 'ea sports college football 27');
});

test('library matching suppresses exact same title owned in another store', () => {
  const items = [{ key: 'playstation:example', source: 'playstation', id: 'example', title: 'Example Game', titleKey: 'example game' }];
  const library = {
    items: [{ store: 'steam', id: '123', title: 'Example Game', titleKey: 'example game', state: 'owned', confidence: 'exact-id' }]
  };
  const match = matchLibrary(items, library).get('playstation:example');
  assert.equal(match.state, 'owned');
  assert.equal(match.confidence, 'cross-title');
  assert.equal(match.crossStore, true);

  const aliasLibrary = {
    items: [{ store: 'nintendo', title: 'Example Game Special Edition', titleKey: 'example game special edition', aliases: ['Example Game'], state: 'owned', confidence: 'manual' }]
  };
  assert.equal(matchLibrary(items, aliasLibrary).get('playstation:example')?.state, 'owned');
});

test('ownership aliases are exact alternatives rather than series-wide matches', () => {
  const library = {
    items: [{
      store: 'xbox',
      id: 'collection',
      title: 'Example Series: Complete Collection',
      titleKey: 'example series complete collection',
      aliases: ['Complete Collection'],
      state: 'owned',
      confidence: 'store-title'
    }]
  };
  const rows = [
    { key: 'google-play:exact', source: 'google-play', id: 'exact', title: 'Complete Collection' },
    { key: 'google-play:sequel', source: 'google-play', id: 'sequel', title: 'Complete Collection II' },
    { key: 'google-play:other', source: 'google-play', id: 'other', title: 'Example Series: Other Collection' }
  ];
  const matches = matchLibrary(rows, library);
  assert.equal(matches.get('google-play:exact')?.state, 'owned');
  assert.equal(matches.has('google-play:sequel'), false);
  assert.equal(matches.has('google-play:other'), false);
});

test('ownership title keys strip only simple platform and edition packaging', () => {
  assert.equal(ownershipTitleKey('Fallout 76 (PC)'), 'fallout 76');
  assert.equal(ownershipTitleKey('Forza Horizon 5 Premium Edition'), 'forza horizon 5');
  assert.equal(ownershipTitleKey('Autonauts PS4 & PS5'), 'autonauts');
  assert.equal(ownershipTitleKey('Mortal Kombat 11 Ultimate'), 'mortal kombat 11');
  assert.equal(ownershipTitleKey('Metro 2033 Redux'), 'metro 2033 redux');
  assert.equal(ownershipTitleKey('Bee Simulator: The Hive'), 'bee simulator the hive');
  assert.equal(ownershipTitleKey('Control Resonant Digital Deluxe Edition'), 'control resonant digital');
});

test('library matching uses packaging keys without treating sequels or subtitles as owned', () => {
  const library = {
    items: [{ store: 'xbox', title: 'Example Game', titleKey: 'example game', state: 'owned', confidence: 'store-title' }]
  };
  const rows = [
    { key: 'steam:edition', source: 'steam', id: 'edition', title: 'Example Game Deluxe Edition' },
    { key: 'steam:platform', source: 'steam', id: 'platform', title: 'Example Game (PC)' },
    { key: 'steam:sequel', source: 'steam', id: 'sequel', title: 'Example Game 2' },
    { key: 'steam:subtitle', source: 'steam', id: 'subtitle', title: 'Example Game: The Hive' }
  ];
  const matches = matchLibrary(rows, library);
  assert.equal(matches.get('steam:edition')?.state, 'owned');
  assert.equal(matches.get('steam:platform')?.state, 'owned');
  assert.equal(matches.has('steam:sequel'), false);
  assert.equal(matches.has('steam:subtitle'), false);
});

test('catalog title resolution uses exact titles or explicit aliases, never prefix guesses', () => {
  const catalog = [
    { id: 'base', title: 'Example Game', titleKey: 'example game', type: 'game' },
    { id: 'sequel', title: 'Example Game 2', titleKey: 'example game 2', type: 'game' },
    { id: 'edition', title: 'Example Game Deluxe Edition', titleKey: 'example game deluxe edition', type: 'game' }
  ];
  const index = buildCatalogIndex(catalog);
  assert.equal(resolveCatalogTitle({ title: 'Example Game' }, index).entry.id, 'base');
  assert.equal(resolveCatalogTitle({ title: 'Example Game Special Edition' }, index), null);
  assert.equal(resolveCatalogTitle({ title: 'Example Game Special Edition', aliases: ['Example Game'] }, index).method, 'curated-alias');
});

test('Ephellon catalog normalization keeps reference lookup data and image URLs but drops prices', () => {
  const entries = normalizeEphellonEntries([
    {
      name: 'Example Game™',
      type: 'game',
      price: '$19.99',
      image: 'https://example.invalid/image.png',
      href: 'https://www.xbox.com/en-us/games/store/example/9PTEST12345',
      uuid: '9PTEST12345',
      platforms: ['Xbox One', 'Xbox Series X|S'],
      rating: 'teen'
    }
  ], 'xbox');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].id, '9PTEST12345');
  assert.equal(entries[0].titleKey, 'example game');
  assert.equal(entries[0].price, undefined);
  assert.equal(entries[0].image, 'https://example.invalid/image.png');
  assert.deepEqual(entries[0].platforms, ['Xbox One', 'Xbox Series X|S']);
});
