const DEFAULT_USER_AGENT = 'bobdavies-deals/0.1 (+https://github.com/bobbigmac/deals; static-public-deals-dashboard)';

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
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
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
      if (metrics) {
        metrics.requests = (metrics.requests || 0) + 1;
        metrics.bytes = (metrics.bytes || 0) + Buffer.byteLength(text);
      }
      if (!response.ok) {
        throw new SourceHttpError(`HTTP ${response.status} for ${url}`, {
          status: response.status,
          url,
          bodyPreview: text.slice(0, 500)
        });
      }
      return { text, response };
    } catch (error) {
      lastError = error;
      if (metrics) metrics.requests = (metrics.requests || 0) + (error instanceof SourceHttpError ? 0 : 1);
      if (attempt < retries) await sleep(750 * (attempt + 1));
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
    throw new SourceHttpError(`Invalid JSON from ${url}: ${error.message}`, { url, bodyPreview: text.slice(0, 500) });
  }
}

export function csvChunks(values, size) {
  const chunks = [];
  for (let index = 0; index < values.length; index += size) chunks.push(values.slice(index, index + size));
  return chunks;
}
