import { sha256 } from '../cache/io.js';

export function jsonBytesAndHash(payload) {
  const body = JSON.stringify(payload) + '\n';
  return { bytes: Buffer.byteLength(body), sha256: sha256(body) };
}

export function contentAddressedJsonFile(file, payload) {
  const info = jsonBytesAndHash(payload);
  return {
    file: file.replace(/\.json$/, `.${info.sha256.slice(0, 16)}.json`),
    ...info
  };
}
