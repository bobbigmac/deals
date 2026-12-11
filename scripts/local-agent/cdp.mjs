import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const CDP_BASE = process.env.CDP_BASE || 'http://127.0.0.1:9222';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const jitter = (base, spread) => base + Math.floor(Math.random() * spread);

export function stamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function writeJsonAtomic(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  renameSync(tmp, file);
}

export function appendJsonl(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value) + '\n', { flag: 'a' });
}

export function readJson(file, fallback = null) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; }
}

export function parseArgs(argv = process.argv.slice(2)) {
  const args = new Map();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const [key, inline] = arg.slice(2).split('=', 2);
    if (inline !== undefined) args.set(key, inline);
    else if (argv[i + 1] && !argv[i + 1].startsWith('--')) args.set(key, argv[++i]);
    else args.set(key, true);
  }
  return args;
}

export function outputRoot(args, fallback = `${process.cwd()}/.working/local-agent-output`) {
  return String(args.get('output') || fallback).replace(/\/$/, '');
}

export function outputRootFromArgv(argv = process.argv.slice(2), fallback = `${process.cwd()}/.working/local-agent-output`) {
  const inline = argv.find((arg) => arg.startsWith('--output='));
  if (inline) return inline.slice('--output='.length).replace(/\/$/, '');
  const index = argv.indexOf('--output');
  if (index >= 0 && argv[index + 1]) return argv[index + 1].replace(/\/$/, '');
  return String(process.env.LOCAL_AGENT_OUTPUT || fallback).replace(/\/$/, '');
}

export async function cdpJson(path) {
  const response = await fetch(`${CDP_BASE}${path}`);
  if (!response.ok) throw new Error(`CDP HTTP ${response.status} for ${path}`);
  return response.json();
}

export async function listTabs() {
  return cdpJson('/json');
}

export async function findPage(match) {
  const tabs = await listTabs();
  const needle = String(match || '').toLowerCase();
  const target = tabs.find((tab) => tab.type === 'page' && tab.id.startsWith(match))
    || tabs.find((tab) => tab.type === 'page' && String(tab.url || '').toLowerCase().includes(needle))
    || tabs.find((tab) => tab.type === 'page' && String(tab.title || '').toLowerCase().includes(needle));
  if (!target) throw new Error(`No CDP page target matches ${match}`);
  return target;
}

export class CDPConnection {
  static async connect(wsUrl) {
    if (typeof WebSocket !== 'function') {
      throw new Error('Node WebSocket client is unavailable; use Node 22.12+ as required by this project');
    }
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    return new CDPConnection(ws);
  }

  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
    ws.addEventListener('message', async (event) => {
      let msg;
      try {
        let raw = event.data;
        if (raw instanceof Blob) raw = await raw.text();
        if (raw instanceof ArrayBuffer) raw = Buffer.from(raw).toString('utf8');
        msg = JSON.parse(String(raw));
      } catch { return; }
      if (!msg.id) {
        if (msg.method) for (const listener of [...this.listeners]) {
          try { listener(msg); } catch {}
        }
        return;
      }
      const pending = this.pending.get(msg.id);
      if (!pending) return;
      this.pending.delete(msg.id);
      if (msg.error) pending.reject(new Error(`${pending.method}: ${msg.error.message}`));
      else pending.resolve(msg.result);
    });
    const rejectAll = (error) => {
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
    };
    ws.addEventListener('close', () => rejectAll(new Error('CDP websocket closed')));
    ws.addEventListener('error', () => rejectAll(new Error('CDP websocket error')));
  }

  call(method, params = {}, timeoutMs = 30000) {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method}: timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, {
        method,
        resolve(value) { clearTimeout(timeout); resolve(value); },
        reject(error) { clearTimeout(timeout); reject(error); },
      });
    });
  }

  onEvent(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async evaluate(expression, timeoutMs = 30000) {
    const response = await this.call('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    }, timeoutMs);
    if (response?.exceptionDetails) {
      throw new Error(`Runtime.evaluate exception: ${JSON.stringify(response.exceptionDetails).slice(0, 1000)}`);
    }
    return response?.result?.value;
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

export class PageSession {
  constructor(target) {
    this.target = target;
    this.cdp = null;
    this.requestRecords = new Map();
    this.networkEvents = [];
    this.networkSequence = 0;
  }

  static async open(match) {
    const target = await findPage(match);
    const session = new PageSession(target);
    await session.connect();
    return session;
  }

  async connect() {
    if (!this.cdp) this.cdp = await CDPConnection.connect(this.target.webSocketDebuggerUrl);
    return this.cdp;
  }

  async activate() {
    try {
      const response = await fetch(`${CDP_BASE}/json/activate/${this.target.id}`);
      return response.ok;
    } catch {
      return false;
    }
  }

  async evaluate(expression, timeoutMs = 30000) {
    await this.connect();
    return this.cdp.evaluate(expression, timeoutMs);
  }

  async navigate(url) {
    await this.connect();
    await this.cdp.call('Page.enable', {}, 10000);
    return this.cdp.call('Page.navigate', { url }, 10000);
  }

  async reload() {
    await this.connect();
    await this.cdp.call('Page.enable', {}, 10000);
    return this.cdp.call('Page.reload', { ignoreCache: false }, 10000);
  }

  async enableNetwork({ maxEvents = 2000 } = {}) {
    await this.connect();
    await this.cdp.call('Network.enable', {}, 10000);
    if (this.networkListenerInstalled) return;
    this.networkListenerInstalled = true;
    this.cdp.onEvent((msg) => {
      const params = msg.params || {};
      const url = params.request?.url || params.response?.url || '';
      const requestId = params.requestId || null;
      if (!requestId) return;
      let record = this.requestRecords.get(requestId);
      if (!record) {
        record = { requestId, sequence: ++this.networkSequence, firstEventAt: new Date().toISOString(), url };
        this.requestRecords.set(requestId, record);
      }
      record.lastEventAt = new Date().toISOString();
      if (msg.method === 'Network.requestWillBeSent') {
        record.url = params.request?.url || record.url;
        record.method = params.request?.method || null;
        record.type = params.type || null;
        record.documentURL = params.documentURL || null;
        record.frameId = params.frameId || null;
        record.requestHeaders = sanitizeHeaders(params.request?.headers || {});
        record.postData = redactText(params.request?.postData ?? null);
        record.hasPostData = params.request?.hasPostData ?? null;
        record.initiator = params.initiator || null;
        record.wallTime = params.wallTime || null;
      } else if (msg.method === 'Network.responseReceived') {
        record.status = params.response?.status ?? null;
        record.statusText = params.response?.statusText || null;
        record.mimeType = params.response?.mimeType || null;
        record.responseHeaders = sanitizeHeaders(params.response?.headers || {});
        record.fromDiskCache = params.response?.fromDiskCache ?? null;
        record.fromServiceWorker = params.response?.fromServiceWorker ?? null;
        record.encodedDataLength = params.response?.encodedDataLength ?? null;
        record.remoteIPAddress = params.response?.remoteIPAddress || null;
      } else if (msg.method === 'Network.loadingFinished') {
        record.finished = true;
        record.finishedAt = new Date().toISOString();
        record.finishedEncodedDataLength = params.encodedDataLength ?? null;
      } else if (msg.method === 'Network.loadingFailed') {
        record.failed = true;
        record.failedAt = new Date().toISOString();
        record.errorText = params.errorText || null;
        record.canceled = params.canceled ?? null;
      }
      if (this.networkEvents.length < maxEvents) {
        this.networkEvents.push({
          at: new Date().toISOString(),
          method: msg.method,
          requestId,
          url,
          status: record.status ?? null,
        });
      }
    });
  }

  matchingRequests(pattern) {
    const regex = pattern instanceof RegExp ? pattern : new RegExp(String(pattern), 'i');
    return [...this.requestRecords.values()].filter((record) => regex.test(record.url || ''));
  }

  async responseBody(requestId) {
    try {
      const response = await this.cdp.call('Network.getResponseBody', { requestId }, 10000);
      if (!response) return null;
      return {
        body: response.body ?? '',
        base64Encoded: !!response.base64Encoded,
      };
    } catch (error) {
      return { error: String(error) };
    }
  }

  async requestPostData(requestId) {
    try {
      const response = await this.cdp.call('Network.getRequestPostData', { requestId }, 10000);
      return redactText(response?.postData ?? null);
    } catch {
      return null;
    }
  }

  networkCursor() {
    return this.networkSequence;
  }

  networkSince(sequence = 0, { pattern = null, includeResources = true } = {}) {
    const regex = pattern ? (pattern instanceof RegExp ? pattern : new RegExp(String(pattern), 'i')) : null;
    return [...this.requestRecords.values()]
      .filter((record) => record.sequence > sequence)
      .filter((record) => includeResources || ['Fetch', 'XHR', 'Document', 'Other'].includes(record.type))
      .filter((record) => !regex || regex.test(record.url || ''))
      .sort((a, b) => a.sequence - b.sequence)
      .map((record) => compactNetworkRecord(record));
  }

  exportNetworkRecords({ pattern = null } = {}) {
    const regex = pattern ? (pattern instanceof RegExp ? pattern : new RegExp(String(pattern), 'i')) : null;
    return [...this.requestRecords.values()]
      .filter((record) => !regex || regex.test(record.url || ''))
      .sort((a, b) => a.sequence - b.sequence)
      .map((record) => compactNetworkRecord(record));
  }

  close() {
    try { this.cdp?.close(); } catch {}
    this.cdp = null;
  }
}

function compactNetworkRecord(record) {
  return {
    sequence: record.sequence,
    method: record.method || null,
    url: sanitizeUrl(record.url) || null,
    type: record.type || null,
    status: record.status ?? null,
    mimeType: record.mimeType || null,
    finished: !!record.finished,
    failed: !!record.failed,
    errorText: record.errorText || null,
    encodedDataLength: record.finishedEncodedDataLength ?? record.encodedDataLength ?? null,
    fromDiskCache: record.fromDiskCache ?? null,
    fromServiceWorker: record.fromServiceWorker ?? null,
    hasPostData: record.hasPostData ?? null,
    postDataPreview: typeof record.postData === 'string' ? record.postData.slice(0, 1200) : null,
    firstEventAt: record.firstEventAt || null,
    finishedAt: record.finishedAt || null,
  };
}

function sanitizeUrl(value) {
  if (typeof value !== 'string') return value ?? null;
  try {
    const url = new URL(value);
    for (const key of [...url.searchParams.keys()]) {
      if (/token|auth|sig|signature|session|jwt|duid/i.test(key)) url.searchParams.set(key, '[redacted]');
    }
    const variables = url.searchParams.get('variables');
    if (variables && /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/.test(variables)) {
      url.searchParams.set('variables', variables.replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[redacted-jwt]'));
    }
    return url.toString();
  } catch {
    return value.replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[redacted-jwt]');
  }
}

function redactText(value) {
  if (typeof value !== 'string') return value ?? null;
  return value
    .replace(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/g, '[redacted-jwt]')
    .replace(/(auth|token|signature|sig|password|secret)=([^&\s]+)/gi, '$1=[redacted]')
    .replace(/("(?:[^"]*(?:auth|token|csrf|session|signature|sig|password|secret))"\s*:\s*")(?:null|true|false|[^"]*)/gi, '$1[redacted]')
    .slice(0, 20000);
}

function sanitizeHeaders(headers) {
  const output = {};
  for (const [key, value] of Object.entries(headers || {})) {
    if (/^(authorization|cookie|csrf-token|x-csrf-token|anti-csrftoken-a2z|x-ms-token|x-xbl-contract-version|x-ms-device-info)$/i.test(key)) output[key] = '[redacted]';
    else output[key] = value;
  }
  return output;
}

export function abortSignalFromProcess(logPrefix = 'collector') {
  let requested = false;
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      if (!requested) {
        requested = true;
        console.error(`${logPrefix}: ${signal} received; finishing current checkpoint before stopping`);
      }
    });
  }
  return () => requested;
}
