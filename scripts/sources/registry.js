import { collectNintendo } from './nintendo.js';
import { collectPlayStation } from './playstation.js';
import { collectXbox } from './xbox.js';
import { collectGooglePlay } from './google-play.js';
import { collectSteam } from './steam.js';

const ADAPTERS = {
  'nintendo-solr': collectNintendo,
  'playstation-graphql': collectPlayStation,
  'xbox-catalog': collectXbox,
  'google-play-collection': collectGooglePlay,
  'steam-specials': collectSteam
};

export function adapterFor(name) {
  const adapter = ADAPTERS[name];
  if (!adapter) throw new Error(`Unknown source adapter: ${name}`);
  return adapter;
}
