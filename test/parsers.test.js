import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGooglePlayCollection } from '../scripts/sources/google-play.js';
import { parseSteamResults } from '../scripts/sources/steam.js';
import { parseLibraryInput, titleKey, matchLibrary } from '../src/assets/library.js';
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

test('Steam parser extracts sale rows from results_html', () => {
  const html = `<a href="https://store.steampowered.com/app/1091500/Cyberpunk_2077/?snr=test" data-ds-appid="1091500" class="search_result_row"><div class="search_capsule"><img src="https://example.com/capsule.jpg" ></div><span class="title">Cyberpunk 2077</span><span class="platform_img win"></span><div class="discount_block search_discount_block" data-price-final="1499" data-discount="70"><div class="discount_pct">-70%</div><div class="discount_original_price">£49.99</div><div class="discount_final_price">£14.99</div></div></a>`;
  const items = parseSteamResults(html);
  assert.equal(items.length, 1);
  assert.equal(items[0].sourceId, '1091500');
  assert.equal(items[0].offers[0].price.currentMinor, 1499);
  assert.deepEqual(items[0].platforms, ['Windows']);
});

test('library input accepts canonical JSON arrays, CSV and newline text', () => {
  assert.equal(parseLibraryInput('[{"store":"steam","id":"1","state":"owned"}]').length, 1);
  const csv = parseLibraryInput('store,id,title,state\nsteam,1091500,Cyberpunk 2077,owned\n');
  assert.equal(csv[0].id, '1091500');
  const lines = parseLibraryInput('steam:1091500:Cyberpunk 2077\nxbox:BX3M8L83BBRW:Cyberpunk 2077:owned');
  assert.equal(lines.length, 2);
  assert.equal(lines[1].state, 'owned');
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

test('catalog title resolution uses exact titles or explicit aliases, never prefix guesses', () => {
  const catalog = [
    { id: 'base', title: 'Example Game', titleKey: 'example game', type: 'game' },
    { id: 'sequel', title: 'Example Game 2', titleKey: 'example game 2', type: 'game' },
    { id: 'edition', title: 'Example Game Deluxe Edition', titleKey: 'example game deluxe edition', type: 'game' }
  ];
  const index = buildCatalogIndex(catalog);
  assert.equal(resolveCatalogTitle({ title: 'Example Game' }, 'test', index).entry.id, 'base');
  assert.equal(resolveCatalogTitle({ title: 'Example Game Special Edition' }, 'test', index), null);
  assert.equal(resolveCatalogTitle({ title: 'Example Game Special Edition', aliases: ['Example Game'] }, 'test', index).method, 'curated-alias');
});

test('Ephellon catalog normalization keeps compact ID/title lookup data only', () => {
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
  assert.equal(entries[0].image, undefined);
  assert.deepEqual(entries[0].platforms, ['Xbox One', 'Xbox Series X|S']);
});
