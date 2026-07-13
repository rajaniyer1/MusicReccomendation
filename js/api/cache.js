import { CONFIG } from '../config.js';

// In-memory cache serves repeat calls within a single page instantly.
// localStorage persists results across page navigations and browser
// restarts, so returning to an artist/album you've already opened
// this week skips the network entirely until the TTL expires.
const memory = new Map();
const PREFIX = 'rjmusic:cache:';
let evictedOnce = false;

// Slow-changing data (biography, discography classification) is cached far
// longer than volatile data (search results) — this matters most for
// MusicBrainz, which is rate-limited to ~1 request/second, so a long TTL is
// what keeps repeat visits fast instead of re-paying that cost every time.
const DEFAULT_TTL = CONFIG.CACHE_TTL;
const LONG_TTL = 7 * 24 * 60 * 60 * 1000; // 7 days

function keyFor(namespace, params) {
  return `${PREFIX}${namespace}:${JSON.stringify(params)}`;
}

/** Get a cached value (memory first, then localStorage), or null if missing/expired. */
export function getCached(namespace, params, ttl = DEFAULT_TTL) {
  const key = keyFor(namespace, params);

  if (memory.has(key)) {
    const entry = memory.get(key);
    if (Date.now() - entry.time < ttl) return entry.value;
    memory.delete(key);
  }

  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (Date.now() - entry.time > ttl) {
      localStorage.removeItem(key);
      return null;
    }
    memory.set(key, entry);
    return entry.value;
  } catch {
    return null;
  }
}

export function setCached(namespace, params, value) {
  const key = keyFor(namespace, params);
  const entry = { time: Date.now(), value };
  memory.set(key, entry);
  try {
    localStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // Quota exceeded — evict our own oldest cache entries once, then give up
    // silently (memory cache still works for the rest of this page view).
    if (!evictedOnce) {
      evictedOnce = true;
      evictOldestCacheEntries();
      try {
        localStorage.setItem(key, JSON.stringify(entry));
      } catch {
        /* still full — fine, memory cache covers this session */
      }
    }
  }
}

function evictOldestCacheEntries(count = 40) {
  try {
    const entries = Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .map((k) => {
        try {
          return { key: k, time: JSON.parse(localStorage.getItem(k)).time || 0 };
        } catch {
          return { key: k, time: 0 };
        }
      })
      .sort((a, b) => a.time - b.time);
    entries.slice(0, count).forEach((e) => localStorage.removeItem(e.key));
  } catch {
    /* ignore */
  }
}

// Tracks fetches currently in flight so two callers asking for the same
// thing at the same moment (e.g. an artist showing up in both "Similar
// Artists" and "Collaborators" before either has finished loading) share
// one network request instead of firing a duplicate.
const inFlight = new Map();

/** Wrap an async fetcher with cache-read/write, long-TTL option, and in-flight dedup. */
export function cached(namespace, params, fetcher, { longTtl = false } = {}) {
  const ttl = longTtl ? LONG_TTL : DEFAULT_TTL;
  const hit = getCached(namespace, params, ttl);
  if (hit !== null) return Promise.resolve(hit);

  const key = keyFor(namespace, params);
  if (inFlight.has(key)) return inFlight.get(key);

  const promise = (async () => {
    try {
      const value = await fetcher();
      setCached(namespace, params, value);
      return value;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
}
