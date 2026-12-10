const DEFAULT_USER_AGENT = 'bobdavies-deals/0.1 (+https://github.com/bobbigmac/deals; static-public-deals-dashboard)';
const MAX_METRIC_EVENTS = 250;

export class SourceHttpError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'SourceHttpError';
    Object.assign(this, details);
  }
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createHttpMetrics() {
  return { requests: 0, bytes: 0, statusCounts: {}, events: [] };
}

function endpointLabel(url) {
  try {
    const parsed = new URL(url);
    const parts = [];
    for (const key of ['start', 'count', 'offset', 'rows', 'skipItems']) {
      if (parsed.searchParams.has(key)) parts.push(`${key}=${parsed.searchParams.get(key)}`);
    }
    if (parsed.searchParams.has('bigIds')) parts.push(`bigIds=${parsed.searchParams.get('bigIds').split(',').length}ids`);
    for (const key of ['variables', 'extensions', 'query']) {
      if (parsed.searchParams.has(key)) parts.push(`${key}=…`);
    }
    return `${parsed.host}${parsed.pathname}${parts.length ? `?${parts.join('&')}` : ''}`;
  } catch (_) {
    return String(url).slice(0, 180);
  }
}

function botChallengeHint(text) {
  const sample = String(text || '').slice(0, 4000);
  return /cf-chl|cloudflare challenge|h-captcha|g-recaptcha|akamai.{0,80}bot|unusual traffic|access denied|are you a robot/i.test(sample);
}

function statusKey(status) {
  return Number.isFinite(status) ? String(status) : 'network-error';
}

function recordMetrics(metrics, event) {
  if (!metrics) return;
  metrics.requests = (metrics.requests || 0) + 1;
  metrics.bytes = (metrics.bytes || 0) + (event.bytes || 0);
  metrics.statusCounts = metrics.statusCounts || {};
  const key = statusKey(event.status);
  metrics.statusCounts[key] = (metrics.statusCounts[key] || 0) + 1;
  metrics.events = metrics.events || [];
  metrics.events.push({
    at: new Date().toISOString(),
    method: event.method,
    endpoint: event.endpoint,
    status: event.status ?? null,
    ok: event.ok === true,
    bytes: event.bytes || 0,
    durationMs: event.durationMs || 0,
    attempt: event.attempt || 1,
    error: event.error || null,
    botHint: event.botHint === true
  });
  if (metrics.events.length > MAX_METRIC_EVENTS) metrics.events.splice(0, metrics.events.length - MAX_METRIC_EVENTS);
  if (process.env.DEALS_LOG_REQUESTS === '1') {
    const status = event.status ?? 'network-error';
    const suffix = event.error ? ` ${event.error}` : '';
    console.log(`http ${status} ${event.method} ${event.endpoint} ${event.bytes || 0}B ${event.durationMs || 0}ms attempt=${event.attempt || 1}${suffix}`);
  }
}

function shouldRetry(error) {
  if (!error?.status) return true;
  return error.status === 408 || error.status >= 500;
}

export async function fetchText(url, {
  headers = {},
  method = 'GET',
  body = undefined,
  timeoutMs = 20000,
  retries = 1,
  metrics = null,
  accept = 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8'
} = {}) {
  let lastError = null;
  const endpoint = endpointLabel(url);
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const requestStarted = Date.now();
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        method,
        body,
        headers: {
          'user-agent': DEFAULT_USER_AGENT,
          accept,
          ...headers
        }
      });
      const text = await response.text();
      const bytes = Buffer.byteLength(text);
      const hint = botChallengeHint(text);
      recordMetrics(metrics, {
        method,
        endpoint,
        status: response.status,
        ok: response.ok,
        bytes,
        durationMs: Date.now() - requestStarted,
        attempt: attempt + 1,
        botHint: hint
      });
      if (!response.ok) {
        throw new SourceHttpError(`HTTP ${response.status} for ${endpoint}`, {
          status: response.status,
          url,
          endpoint,
          bodyPreview: text.slice(0, 500),
          botHint: hint
        });
      }
      return { text, response };
    } catch (error) {
      if (!(error instanceof SourceHttpError)) {
        const timedOut = error?.name === 'AbortError';
        const message = timedOut ? `timeout after ${timeoutMs}ms` : (error?.message || 'network error');
        recordMetrics(metrics, {
          method,
          endpoint,
          status: null,
          ok: false,
          bytes: 0,
          durationMs: Date.now() - requestStarted,
          attempt: attempt + 1,
          error: message
        });
        if (timedOut) {
          lastError = new SourceHttpError(`Timeout after ${timeoutMs}ms for ${endpoint}`, {
            url,
            endpoint,
            networkError: 'timeout'
          });
        } else {
          lastError = error;
        }
      } else {
        lastError = error;
      }
      if (attempt >= retries || !shouldRetry(lastError)) break;
      await sleep(750 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

export async function fetchJson(url, options = {}) {
  const { text, response } = await fetchText(url, {
    ...options,
    accept: options.accept || 'application/json'
  });
  try {
    return { json: JSON.parse(text), response, text };
  } catch (error) {
    throw new SourceHttpError(`Invalid JSON from ${endpointLabel(url)}: ${error.message}`, {
      url,
      endpoint: endpointLabel(url),
      status: response.status,
      contentType: response.headers.get('content-type') || null,
      bodyPreview: text.slice(0, 500)
    });
  }
}

function countStatuses(statusCounts, predicate) {
  let count = 0;
  for (const [key, value] of Object.entries(statusCounts || {})) {
    const status = Number(key);
    if (Number.isFinite(status) && predicate(status)) count += value;
  }
  return count;
}

export function summarizeHttpMetrics(metrics = {}, { includeEvents = false, maxEvents = 150 } = {}) {
  const statusCounts = { ...(metrics.statusCounts || {}) };
  const events = [...(metrics.events || [])];
  const networkErrors = statusCounts['network-error'] || 0;
  const successfulResponses = countStatuses(statusCounts, (status) => status >= 200 && status < 400);
  const clientErrors = countStatuses(statusCounts, (status) => status >= 400 && status < 500);
  const serverErrors = countStatuses(statusCounts, (status) => status >= 500);
  const rateLimited = (statusCounts['429'] || 0) > 0;
  const forbiddenResponses = (statusCounts['401'] || 0) + (statusCounts['403'] || 0) + (statusCounts['418'] || 0);
  const hinted = events.some((event) => event.botHint === true);
  const botBlockSuspected = hinted || forbiddenResponses > 0;
  const anomalies = [];
  if (rateLimited) anomalies.push(`rate-limited responses: ${statusCounts['429']}`);
  if (forbiddenResponses) anomalies.push(`forbidden/bot-filter responses: ${forbiddenResponses}`);
  if (hinted) anomalies.push('response body resembled a bot challenge or access-denied page');
  if (serverErrors) anomalies.push(`server-error responses: ${serverErrors}`);
  if (networkErrors) anomalies.push(`network/timeout errors: ${networkErrors}`);
  const otherClientErrors = clientErrors - (statusCounts['429'] || 0) - forbiddenResponses;
  if (otherClientErrors > 0) anomalies.push(`other client-error responses: ${otherClientErrors}`);

  const summary = {
    requests: metrics.requests || 0,
    bytes: metrics.bytes || 0,
    statusCounts,
    successfulResponses,
    clientErrors,
    serverErrors,
    networkErrors,
    rateLimited,
    botBlockSuspected,
    clean: anomalies.length === 0,
    anomalies
  };
  if (includeEvents) summary.events = events.slice(-maxEvents);
  return summary;
}

export function formatStatusCounts(statusCounts = {}) {
  const entries = Object.entries(statusCounts).sort(([a], [b]) => a.localeCompare(b));
  return entries.length ? entries.map(([status, count]) => `${status}×${count}`).join(' ') : 'no-requests';
}

export function csvChunks(values, size) {
  const chunks = [];
  for (let index = 0; index < values.length; index += size) chunks.push(values.slice(index, index + size));
  return chunks;
}
