import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw new Error(`Unable to parse JSON ${file}: ${error.message}`);
  }
}

export function writeJsonAtomic(file, value, { pretty = false } = {}) {
  ensureDir(path.dirname(file));
  const body = JSON.stringify(value, null, pretty ? 2 : 0) + '\n';
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, body);
  fs.renameSync(tmp, file);
  return Buffer.byteLength(body);
}

export function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

export function contentHash(value) {
  return sha256(stableStringify(value));
}

export function nowIso() {
  return new Date().toISOString();
}

export function titleKey(title) {
  return String(title || '')
    .replace(/[™®©]/g, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function moneyMinor(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value * 100);
  const cleaned = String(value).replace(/[^0-9,.-]/g, '').replace(/,/g, '');
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

export function parseDiscountPercent(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const match = String(value).match(/(\d+(?:\.\d+)?)\s*%/);
  return match ? Number(match[1]) : null;
}

export function calculateDiscountPercent(originalMinor, currentMinor) {
  if (!Number.isFinite(originalMinor) || !Number.isFinite(currentMinor) || originalMinor <= 0) return null;
  return Math.round(((originalMinor - currentMinor) / originalMinor) * 1000) / 10;
}

export function decodeEntities(text) {
  if (!text) return '';
  const named = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', pound: '£', euro: '€'
  };
  return String(text)
    .replace(/&#(x?[0-9a-fA-F]+);/g, (_, code) => {
      const radix = code.toLowerCase().startsWith('x') ? 16 : 10;
      const value = Number.parseInt(code.replace(/^x/i, ''), radix);
      return Number.isFinite(value) ? String.fromCodePoint(value) : '';
    })
    .replace(/&([a-zA-Z]+);/g, (all, name) => named[name] ?? all);
}

export function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatMoney(minor, currency = 'GBP') {
  if (!Number.isFinite(minor)) return '';
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(minor / 100);
}

export function isoDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
