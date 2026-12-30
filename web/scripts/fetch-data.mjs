import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.SKIP_FETCH_DATA === '1') {
  console.log('[fetch-data] SKIP_FETCH_DATA=1 set; skipping remote archive fetch.');
  process.exit(0);
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, '..', 'public', 'data');
const BASE_URL = (
  process.env.DATA_ARCHIVE_URL ||
  'https://raw.githubusercontent.com/dineshdhayfule/ApexGrid/data'
).replace(/\/+$/, '');

const FALLBACK_FILES = [
  { name: 'predictions_2026.json', required: true },
  { name: 'circuits_2026.json', required: false },
];

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1_500;
const CONCURRENCY = 6;

function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchWithRetry(url) {
  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const bustUrl = `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(bustUrl, {
        signal: controller.signal,
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (res.status >= 500 && res.status < 600 && attempt < MAX_ATTEMPTS) {
        lastErr = new Error(`HTTP ${res.status} ${res.statusText}`);
        console.warn(`[fetch-data] Attempt ${attempt}/${MAX_ATTEMPTS} failed for ${url} (${lastErr.message}); retrying...`);
        await sleep(RETRY_DELAY_MS);
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const text = await res.text();
      return { status: res.status, text };
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isHttp4xx = /^HTTP 4\d\d\b/.test(msg);
      if (isHttp4xx || attempt >= MAX_ATTEMPTS) {
        throw err;
      }
      console.warn(`[fetch-data] Attempt ${attempt}/${MAX_ATTEMPTS} failed for ${url} (${msg}); retrying...`);
      await sleep(RETRY_DELAY_MS);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr ?? new Error(`Failed to fetch ${url}`);
}

mkdirSync(OUT_DIR, { recursive: true });

let hadFatalError = false;
let manifestObj = null;

function resolveSafeOutputPath(name) {
  if (typeof name !== 'string' || !name || name.startsWith('/') || name.startsWith('\\') || name.includes('..')) {
    throw new Error(`Unsafe archive filename: ${String(name)}`);
  }
  const dest = resolve(OUT_DIR, name);
  const outPrefix = OUT_DIR.endsWith(sep) ? OUT_DIR : `${OUT_DIR}${sep}`;
  if (!dest.startsWith(outPrefix)) {
    throw new Error(`Path traversal rejected for: ${name}`);
  }
  return dest;
}

async function downloadJsonFile(name, required, expectedHash = null) {
  let dest;
  try {
    dest = resolveSafeOutputPath(name);
  } catch (err) {
    console.error(`[fetch-data] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    if (required) hadFatalError = true;
    return null;
  }
  const url = `${BASE_URL}/${encodeURI(name)}`;
  const hasLocal = existsSync(dest);

  if (hasLocal && expectedHash) {
    try {
      if (sha256File(dest) === expectedHash) {
        console.log(`[fetch-data] SKIP ${name} (hash match)`);
        return null;
      }
    } catch (err) {
      console.warn(`[fetch-data] WARN: Local hash check failed for ${name} (${err instanceof Error ? err.message : String(err)}); re-downloading.`);
    }
  }

  try {
    const { status, text } = await fetchWithRetry(url);
    const parsed = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('Response JSON root is not an object');
    }

    writeFileSync(dest, text, 'utf8');
    console.log(`[fetch-data] HTTP ${status} ${name} (${Buffer.byteLength(text, 'utf8')} bytes)`);
    return parsed;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (hasLocal) {
      console.warn(`[fetch-data] WARN: Failed to fetch ${name} (${reason}); keeping existing local file.`);
    } else if (required) {
      console.error(`[fetch-data] ERROR: Missing required ${name} remotely (${reason}) and locally.`);
      hadFatalError = true;
    } else {
      console.warn(`[fetch-data] WARN: Optional ${name} unavailable (${reason}).`);
    }
    return null;
  }
}

manifestObj = await downloadJsonFile('manifest.json', true);

const dynamicFiles = [];
if (manifestObj && typeof manifestObj.files === 'object' && manifestObj.files !== null) {
  const seen = new Set();
  for (const entry of Object.values(manifestObj.files)) {
    if (!entry || typeof entry !== 'object') continue;
    const hashes = entry.hashes && typeof entry.hashes === 'object' ? entry.hashes : {};
    if (typeof entry.predictions === 'string' && entry.predictions && !seen.has(entry.predictions)) {
      seen.add(entry.predictions);
      dynamicFiles.push({
        name: entry.predictions,
        required: true,
        hash: typeof hashes.predictions === 'string' ? hashes.predictions : null,
      });
    }
    if (typeof entry.circuits === 'string' && entry.circuits && !seen.has(entry.circuits)) {
      seen.add(entry.circuits);
      dynamicFiles.push({
        name: entry.circuits,
        required: false,
        hash: typeof hashes.circuits === 'string' ? hashes.circuits : null,
      });
    }
    if (typeof entry.index === 'string' && entry.index && !seen.has(entry.index)) {
      seen.add(entry.index);
      dynamicFiles.push({
        name: entry.index,
        required: false,
        hash: typeof hashes.index === 'string' ? hashes.index : null,
      });
    }
  }
}

const filesToFetch = dynamicFiles.length > 0 ? dynamicFiles : FALLBACK_FILES;
let nextIdx = 0;
async function runWorker() {
  while (nextIdx < filesToFetch.length) {
    const idx = nextIdx;
    nextIdx += 1;
    const file = filesToFetch[idx];
    await downloadJsonFile(file.name, file.required, file.hash ?? null);
  }
}
const workerCount = Math.min(CONCURRENCY, filesToFetch.length);
await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

if (hadFatalError) {
  process.exit(1);
}
