import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, '..', 'public', 'data');
const BASE_URL = (
  process.env.DATA_ARCHIVE_URL ||
  'https://raw.githubusercontent.com/dineshdhayfule/ApexGrid/data'
).replace(/\/+$/, '');

const FILES = [
  { name: 'manifest.json', required: true },
  { name: 'predictions_2026.json', required: true },
  { name: 'circuits_2026.json', required: false },
];

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1_500;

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

for (const file of FILES) {
  const url = `${BASE_URL}/${file.name}`;
  const dest = join(OUT_DIR, file.name);
  const hasLocal = existsSync(dest);

  try {
    const { status, text } = await fetchWithRetry(url);
    const parsed = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('Response JSON root is not an object');
    }

    writeFileSync(dest, text, 'utf8');
    console.log(`[fetch-data] HTTP ${status} ${file.name} (${Buffer.byteLength(text, 'utf8')} bytes)`);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (hasLocal) {
      console.warn(`[fetch-data] WARN: Failed to fetch ${file.name} (${reason}); keeping existing local file.`);
    } else if (file.required) {
      console.error(`[fetch-data] ERROR: Missing required ${file.name} remotely (${reason}) and locally.`);
      hadFatalError = true;
    } else {
      console.warn(`[fetch-data] WARN: Optional ${file.name} unavailable (${reason}).`);
    }
  }
}

if (hadFatalError) {
  process.exit(1);
}
