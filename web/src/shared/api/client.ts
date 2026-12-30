import type { ModelManifest } from './types';
import type { StaticCircuitsFile, StaticSeasonFile, StaticSeasonIndexFile } from './archiveTypes';

const DEFAULT_REMOTE_DATA_BASE = '/data';
const ENV_DATA_BASE = (import.meta.env.VITE_DATA_BASE_URL || '').trim().replace(/\/+$/, '');
const REMOTE_DATA_BASE = ENV_DATA_BASE || DEFAULT_REMOTE_DATA_BASE;
const LOCAL_DATA_BASE = `${import.meta.env.BASE_URL}data`;

const MAX_CACHED_SEASONS = 6;
const FETCH_TIMEOUT_MS = 12_000;

class LruPromiseCache<K, V> {
  private readonly maxEntries: number;
  private readonly store = new Map<K, V>();

  constructor(maxEntries: number) {
    this.maxEntries = maxEntries;
  }

  get(key: K): V | undefined {
    const val = this.store.get(key);
    if (val !== undefined) {
      this.store.delete(key);
      this.store.set(key, val);
    }
    return val;
  }

  set(key: K, val: V): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) {
        this.store.delete(oldest);
      }
    }
    this.store.set(key, val);
  }

  delete(key: K): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

let manifestCachePromise: Promise<ModelManifest> | null = null;
const circuitsCache = new LruPromiseCache<number, Promise<StaticCircuitsFile>>(MAX_CACHED_SEASONS);
const seasonIndexCache = new LruPromiseCache<number, Promise<StaticSeasonIndexFile>>(MAX_CACHED_SEASONS);
const seasonCache = new LruPromiseCache<number, Promise<StaticSeasonFile>>(MAX_CACHED_SEASONS);

export function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function buildDataCandidates(relPath: string): string[] {
  const localUrl = `${LOCAL_DATA_BASE}/${relPath}`;
  const remoteUrl = `${REMOTE_DATA_BASE}/${relPath}`;
  const defaultRemoteUrl = `${DEFAULT_REMOTE_DATA_BASE}/${relPath}`;

  if (import.meta.env.DEV) {
    const urls = [localUrl];
    if (ENV_DATA_BASE) {
      urls.push(`${ENV_DATA_BASE}/${relPath}`);
    }
    if (!urls.includes(defaultRemoteUrl)) {
      urls.push(defaultRemoteUrl);
    }
    return urls;
  }

  return remoteUrl === localUrl ? [remoteUrl] : [remoteUrl, localUrl];
}

function validateArchivePayload<T>(relPath: string, data: unknown): T {
  if (!isRecord(data)) {
    throw new Error(`Invalid JSON object for '${relPath}'`);
  }
  if (relPath.startsWith('circuits_') && (!Array.isArray(data.circuits) || !data.circuits.every(isRecord))) {
    throw new Error(`Invalid 'circuits' array in '${relPath}'`);
  }
  if ((relPath.startsWith('predictions_') || relPath.startsWith('season_')) && (!Array.isArray(data.rounds) || !data.rounds.every(isRecord))) {
    throw new Error(`Invalid 'rounds' array in '${relPath}'`);
  }
  if (relPath === 'manifest.json') {
    if (data.seasons !== undefined && !Array.isArray(data.seasons)) {
      throw new Error(`Invalid 'seasons' field in '${relPath}'`);
    }
    if (data.files !== undefined && !isRecord(data.files)) {
      throw new Error(`Invalid 'files' field in '${relPath}'`);
    }
  }
  return data as T;
}

async function fetchWithTimeout(
  url: string,
  callerSignal?: AbortSignal,
  timeoutMs = FETCH_TIMEOUT_MS,
  bypassCache = false,
): Promise<Response> {
  if (callerSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const controller = new AbortController();
  let timedOut = false;
  const timerId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onCallerAbort = () => controller.abort();
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
  try {
    return await fetch(url, {
      signal: controller.signal,
      cache: bypassCache ? 'reload' : 'default',
    });
  } catch (err) {
    if (timedOut) {
      throw new Error(`request timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timerId);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
}

interface FetchJsonOptions {
  bypassCache?: boolean;
  versionTag?: string | null;
}

function withCallerAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

async function fetchJsonWithFallback<T>(
  relPath: string,
  signal?: AbortSignal,
  options?: FetchJsonOptions,
): Promise<T> {
  const bypassCache = Boolean(options?.bypassCache);
  const versionTag = options?.versionTag?.trim() || null;
  const prefetchMap = (
    globalThis as typeof globalThis & { __APEXGRID_PREFETCH__?: Record<string, Promise<unknown>> }
  ).__APEXGRID_PREFETCH__;
  if (!bypassCache && !ENV_DATA_BASE && prefetchMap && relPath in prefetchMap) {
    const pending = prefetchMap[relPath];
    try {
      const prefetched = await withCallerAbort(pending, signal);
      delete prefetchMap[relPath];
      if (prefetched !== null && prefetched !== undefined) {
        return validateArchivePayload<T>(relPath, prefetched);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      delete prefetchMap[relPath];
    }
  }

  const requestPath =
    versionTag && !bypassCache
      ? `${relPath}${relPath.includes('?') ? '&' : '?'}v=${encodeURIComponent(versionTag)}`
      : relPath;
  const candidates = buildDataCandidates(requestPath);
  const errors: string[] = [];

  for (const url of candidates) {
    try {
      const res = await fetchWithTimeout(url, signal, FETCH_TIMEOUT_MS, bypassCache);
      if (!res.ok) {
        errors.push(`${url} -> HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`);
        continue;
      }
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) {
        errors.push(`${url} -> unexpected HTML response`);
        continue;
      }
      const json: unknown = await res.json();
      return validateArchivePayload<T>(relPath, json);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      errors.push(`${url} -> ${err instanceof Error ? err.message : 'network/parse error'}`);
    }
  }
  const detail = errors.length > 0 ? ` (${errors.join(' | ')})` : '';
  throw new Error(`Season data '${relPath}' unavailable locally or on data branch${detail}.`);
}

export function loadManifest(signal?: AbortSignal, bypassCache = false): Promise<ModelManifest> {
  if (bypassCache) {
    manifestCachePromise = null;
  }
  if (!manifestCachePromise) {
    manifestCachePromise = fetchJsonWithFallback<ModelManifest>('manifest.json', undefined, {
      bypassCache,
    }).catch((err) => {
      manifestCachePromise = null;
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      const year = new Date().getUTCFullYear();
      return {
        schema_version: 2,
        generated_at: '',
        default_season: year,
        model_mode: 'auto',
        seasons: [year],
        files: {},
      };
    });
  }
  return withCallerAbort(manifestCachePromise, signal);
}

async function resolveHistoricalVersionTag(
  year: number,
  kind: 'predictions' | 'circuits' | 'index',
): Promise<string | null> {
  const currentUtcYear = new Date().getUTCFullYear();
  if (year >= currentUtcYear) return null;
  try {
    const manifest = await loadManifest();
    if (manifest.default_season === year) return null;
    const digest = manifest.files?.[String(year)]?.hashes?.[kind];
    return typeof digest === 'string' && digest.length >= 8 ? digest.slice(0, 8) : null;
  } catch {
    return null;
  }
}

export function loadCircuits(
  year: number,
  signal?: AbortSignal,
  bypassCache = false,
): Promise<StaticCircuitsFile> {
  const existing = !bypassCache ? circuitsCache.get(year) : undefined;
  if (existing) return withCallerAbort(existing, signal);
  const promise = (async () => {
    const versionTag = !bypassCache
      ? await resolveHistoricalVersionTag(year, 'circuits')
      : null;
    return fetchJsonWithFallback<StaticCircuitsFile>(`circuits_${year}.json`, undefined, {
      bypassCache,
      versionTag,
    });
  })().catch((err) => {
    circuitsCache.delete(year);
    throw err;
  });
  circuitsCache.set(year, promise);
  return withCallerAbort(promise, signal);
}

export function loadSeasonIndex(
  year: number,
  signal?: AbortSignal,
  bypassCache = false,
): Promise<StaticSeasonIndexFile> {
  const existing = !bypassCache ? seasonIndexCache.get(year) : undefined;
  if (existing) return withCallerAbort(existing, signal);
  const promise = (async () => {
    const versionTag = !bypassCache
      ? await resolveHistoricalVersionTag(year, 'index')
      : null;
    return fetchJsonWithFallback<StaticSeasonIndexFile>(`season_${year}_index.json`, undefined, {
      bypassCache,
      versionTag,
    });
  })().catch((err) => {
    seasonIndexCache.delete(year);
    throw err;
  });
  seasonIndexCache.set(year, promise);
  return withCallerAbort(promise, signal);
}

export function loadSeasonPredictions(
  year: number,
  signal?: AbortSignal,
  bypassCache = false,
): Promise<StaticSeasonFile> {
  const existing = !bypassCache ? seasonCache.get(year) : undefined;
  if (existing) return withCallerAbort(existing, signal);
  const promise = (async () => {
    const versionTag = !bypassCache
      ? await resolveHistoricalVersionTag(year, 'predictions')
      : null;
    return fetchJsonWithFallback<StaticSeasonFile>(`predictions_${year}.json`, undefined, {
      bypassCache,
      versionTag,
    });
  })().catch((err) => {
    seasonCache.delete(year);
    throw err;
  });
  seasonCache.set(year, promise);
  return withCallerAbort(promise, signal);
}

export function clearArchiveCache(year?: number): void {
  manifestCachePromise = null;
  if (year != null) {
    circuitsCache.delete(year);
    seasonIndexCache.delete(year);
    seasonCache.delete(year);
  } else {
    circuitsCache.clear();
    seasonIndexCache.clear();
    seasonCache.clear();
  }
}
