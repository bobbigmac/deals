import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH } from './site-metadata.js';

const WIDTH = OG_IMAGE_WIDTH;
const HEIGHT = OG_IMAGE_HEIGHT;
const BG = '#0e1114';
const PANEL = '#151a20';
const PANEL_STRONG = '#1b2129';
const TEXT = '#e9e7e2';
const MUTED = '#8f98a3';
const LINE = 'rgba(233,231,226,0.14)';
const ACCENT = '#e5484d';
const GOOD = '#66d98a';
const FONT_DISPLAY = 'DejaVu Sans, Arial, sans-serif';
const FONT_BODY = 'DejaVu Sans, Arial, sans-serif';
const FONT_MONO = 'DejaVu Sans Mono, Consolas, monospace';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function text(x, y, content, { family = FONT_BODY, size = 24, weight = 400, fill = TEXT, spacing = 0, anchor = 'start', opacity = 1 }) {
  const spacingAttr = spacing ? ` letter-spacing="${spacing}"` : '';
  return `<text x="${x}" y="${y}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${fill}" letter-spacing="${spacing}" text-anchor="${anchor}" opacity="${opacity}">${esc(content)}</text>`;
}

function lines(values, x, y, options) {
  const lineHeight = options.lineHeight || 1.28;
  return values.map((value, index) => text(x, y + index * options.size * lineHeight, value, options)).join('\n');
}

function chip(x, y, label, color, width) {
  return [
    `<rect x="${x}" y="${y}" width="${width}" height="34" rx="3" fill="${color}" fill-opacity="0.14" stroke="${color}" stroke-opacity="0.78"/>`,
    text(x + 12, y + 23, label, { family: FONT_MONO, size: 14, weight: 700, fill: color, spacing: 0.8 })
  ].join('\n');
}

function storeChips() {
  return [
    chip(72, 440, 'XBOX', '#4fc76f', 76),
    chip(158, 440, 'PLAYSTATION', '#49a7ff', 128),
    chip(296, 440, 'NINTENDO', '#ff4b55', 104),
    chip(410, 440, 'STEAM', '#6f9fd8', 82),
    chip(502, 440, 'GOOGLE PLAY', '#e9e7e2', 126)
  ].join('\n');
}

function browserMarks() {
  return [
    `<rect x="850" y="132" width="272" height="356" rx="8" fill="${PANEL}" stroke="${LINE}"/>`,
    `<rect x="850" y="132" width="272" height="44" rx="8" fill="${PANEL_STRONG}"/>`,
    `<circle cx="876" cy="154" r="6" fill="${ACCENT}"/>`,
    `<circle cx="896" cy="154" r="6" fill="${MUTED}" opacity="0.75"/>`,
    `<circle cx="916" cy="154" r="6" fill="${GOOD}" opacity="0.8"/>`,
    `<rect x="944" y="145" width="150" height="18" rx="3" fill="#0e1114" stroke="${LINE}"/>`,
    `<rect x="874" y="204" width="224" height="118" rx="4" fill="#252b34"/>`,
    `<rect x="890" y="218" width="88" height="28" rx="3" fill="${ACCENT}"/>`,
    text(904, 238, 'SALE', { family: FONT_MONO, size: 15, weight: 800, fill: '#ffffff', spacing: 1.2 }),
    `<rect x="890" y="266" width="150" height="10" rx="2" fill="#46505c"/>`,
    `<rect x="890" y="286" width="106" height="10" rx="2" fill="#343d48"/>`,
    text(890, 370, 'CURRENT PRICE', { family: FONT_MONO, size: 12, weight: 700, fill: MUTED, spacing: 1.1 }),
    text(890, 414, '£', { family: FONT_DISPLAY, size: 52, weight: 800, fill: TEXT }),
    `<line x1="934" y1="408" x2="1018" y2="408" stroke="${GOOD}" stroke-width="5" stroke-linecap="round"/>`,
    `<path d="M1000 394 L1024 408 L1000 422" fill="none" stroke="${GOOD}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
    text(890, 456, 'LOWEST-SEEN SIGNAL', { family: FONT_MONO, size: 12, weight: 700, fill: GOOD, spacing: 0.8 })
  ].join('\n');
}

function cardSvg({ eyebrow, titleLines, bodyLines, footnote, rightEyebrow, rightTitle, rightBody, badge }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${BG}"/>
  <path d="M0 96 H1200 M0 530 H1200" stroke="${LINE}" stroke-width="1"/>
  <path d="M44 0 V630" stroke="${ACCENT}" stroke-width="4"/>
  <circle cx="1058" cy="92" r="170" fill="${ACCENT}" opacity="0.055"/>
  <circle cx="1128" cy="560" r="220" fill="#49a7ff" opacity="0.045"/>
  ${text(72, 62, eyebrow, { family: FONT_MONO, size: 15, weight: 800, fill: MUTED, spacing: 2.2 })}
  ${text(1128, 62, 'bobdavies.co.uk/deals', { family: FONT_MONO, size: 14, fill: MUTED, anchor: 'end' })}
  ${lines(titleLines, 72, 166, { family: FONT_DISPLAY, size: 58, weight: 800, fill: TEXT, lineHeight: 1.15 })}
  ${lines(bodyLines, 72, 316, { family: FONT_BODY, size: 25, weight: 400, fill: '#b9c0c8', lineHeight: 1.42 })}
  ${storeChips()}
  ${text(72, 575, footnote, { family: FONT_MONO, size: 14, fill: MUTED, spacing: 0.5 })}
  ${browserMarks()}
  ${text(986, 116, rightEyebrow, { family: FONT_MONO, size: 11, weight: 800, fill: MUTED, spacing: 1.2, anchor: 'middle' })}
  ${text(986, 526, rightTitle, { family: FONT_DISPLAY, size: 24, weight: 800, fill: TEXT, anchor: 'middle' })}
  ${text(986, 556, rightBody, { family: FONT_BODY, size: 15, fill: MUTED, anchor: 'middle' })}
  <rect x="72" y="92" width="116" height="30" rx="3" fill="${ACCENT}" fill-opacity="0.14" stroke="${ACCENT}" stroke-opacity="0.75"/>
  ${text(86, 113, badge, { family: FONT_MONO, size: 13, weight: 800, fill: ACCENT, spacing: 1.1 })}
</svg>`;
}

async function writeCard(distRoot, fileName, options) {
  const outFile = path.join(distRoot, fileName);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const svg = Buffer.from(cardSvg(options));
  await sharp(svg)
    .jpeg({ quality: 88, mozjpeg: true })
    .toFile(outFile);
  return { file: fileName, bytes: fs.statSync(outFile).size };
}

export async function writeOpenGraphImages(distRoot) {
  return Promise.all([
    writeCard(distRoot, 'og/index.jpg', {
      eyebrow: 'DEALS',
      badge: 'UK / GBP',
      titleLines: ['What is on sale', 'right now?'],
      bodyLines: ['A static UK games-deals dashboard across major storefronts.', 'Owned, rejected and watched games stay in your browser.'],
      footnote: 'NO ACCOUNTS · NO ADS · CLIENT-OWNED LIBRARY STATE',
      rightEyebrow: 'STATIC DATA + LOCAL STATE',
      rightTitle: 'Less noise. More signal.',
      rightBody: 'Exact-title cross-store ownership suppression'
    }),
    writeCard(distRoot, 'og/library.jpg', {
      eyebrow: 'DEALS / OWNED LIBRARY',
      badge: 'LOCAL ONLY',
      titleLines: ['Your owned games,', 'deduplicated locally.'],
      bodyLines: ['A paginated local browser view of games marked as owned.', 'Nothing is uploaded to the static deals server.'],
      footnote: 'DEDUPLICATED LIBRARY · LOCAL STATE · THUMBNAIL DIGEST',
      rightEyebrow: 'READER-OWNED STATE',
      rightTitle: 'No account system.',
      rightBody: 'Library state never leaves the browser'
    }),
    writeCard(distRoot, 'og/settings.jpg', {
      eyebrow: 'DEALS / SETTINGS',
      badge: 'LOCAL ONLY',
      titleLines: ['Your library', 'stays yours.'],
      bodyLines: ['Maintain owned, rejected, subscription and watch state locally.', 'Transfer canonical state files without a server account.'],
      footnote: 'JSON · LOCAL AGENT · USER-CONTROLLED STATE TRANSFER',
      rightEyebrow: 'READER-OWNED STATE',
      rightTitle: 'No account system.',
      rightBody: 'Canonical export stays under user control'
    })
  ]);
}
