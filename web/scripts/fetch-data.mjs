import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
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

const SEASON_FILE_RE = /^(predictions_\d{4}\.json|circuits_\d{4}\.json|season_\d{4}_index\.json)$/;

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

function extractManifestFiles(manifest) {
  const files = [];
  if (!manifest || typeof manifest !== 'object') return files;
  const seen = new Set();
  const pushFile = (name, required, hash = null) => {
    if (typeof name === 'string' && name && !seen.has(name)) {
      seen.add(name);
      files.push({ name, required, hash: typeof hash === 'string' ? hash : null });
    }
  };

  if (manifest.files && typeof manifest.files === 'object') {
    for (const entry of Object.values(manifest.files)) {
      if (!entry || typeof entry !== 'object') continue;
      const hashes = entry.hashes && typeof entry.hashes === 'object' ? entry.hashes : {};
      pushFile(entry.predictions, true, hashes.predictions ?? null);
      pushFile(entry.circuits, false, hashes.circuits ?? null);
      pushFile(entry.index, false, hashes.index ?? null);
    }
  }

  if (files.length === 0) {
    const seasonSet = new Set();
    if (typeof manifest.default_season === 'number' && Number.isInteger(manifest.default_season)) {
      seasonSet.add(manifest.default_season);
    }
    if (Array.isArray(manifest.seasons)) {
      for (const y of manifest.seasons) {
        if (typeof y === 'number' && Number.isInteger(y)) {
          seasonSet.add(y);
        }
      }
    }
    for (const y of [...seasonSet].sort((a, b) => a - b)) {
      pushFile(`predictions_${y}.json`, true, null);
      pushFile(`circuits_${y}.json`, false, null);
      pushFile(`season_${y}_index.json`, false, null);
    }
  }

  return files;
}

function discoverLocalFallbackFiles() {
  const localManifestPath = resolve(OUT_DIR, 'manifest.json');
  if (existsSync(localManifestPath)) {
    try {
      const localManifest = JSON.parse(readFileSync(localManifestPath, 'utf8'));
      const manifestFiles = extractManifestFiles(localManifest);
      if (manifestFiles.length > 0) {
        console.log(`[fetch-data] Using ${manifestFiles.length} fallback entries from local manifest.json.`);
        return manifestFiles;
      }
    } catch (err) {
      console.warn(`[fetch-data] WARN: Failed to read local manifest.json (${err instanceof Error ? err.message : String(err)}).`);
    }
  }

  try {
    const discovered = readdirSync(OUT_DIR)
      .filter((name) => SEASON_FILE_RE.test(name))
      .sort()
      .map((name) => ({
        name,
        required: name.startsWith('predictions_'),
        hash: null,
      }));
    if (discovered.length > 0) {
      console.log(`[fetch-data] Discovered ${discovered.length} local archive fallback file(s).`);
    }
    return discovered;
  } catch {
    return [];
  }
}

manifestObj = await downloadJsonFile('manifest.json', true);

const dynamicFiles = extractManifestFiles(manifestObj);
const filesToFetch = dynamicFiles.length > 0 ? dynamicFiles : discoverLocalFallbackFiles();
if (filesToFetch.length === 0) {
  console.error('[fetch-data] ERROR: No season archive files found from manifest or local disk.');
  process.exit(1);
}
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
