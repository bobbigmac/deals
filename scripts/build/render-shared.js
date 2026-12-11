import { escapeHtml } from '../cache/io.js';
import { sourceLabel } from '../../src/assets/source-labels.js';

export function formatDateTime(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' }).format(new Date(value));
}

export function sourceStatusHtml(manifest) {
  const rows = manifest.markets.map((market) => {
    const state = market.degraded ? 'degraded/partial' : 'current';
    const updated = market.lastSuccessAt || market.updatedAt;
    return `<li><strong>${escapeHtml(sourceLabel(market.source))}</strong>: ${market.count.toLocaleString('en-GB')} deals, ${escapeHtml(state)}, updated ${escapeHtml(formatDateTime(updated))}</li>`;
  });
  return `<section class="source-status" aria-labelledby="source-status-heading">
  <h2 id="source-status-heading">Sources</h2>
  <ul>
${rows.map((row) => `    ${row}`).join('\n')}
  </ul>
</section>`;
}
