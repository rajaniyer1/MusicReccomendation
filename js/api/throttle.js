/**
 * iTunes (and Last.fm) enforce an undocumented per-IP rate limit —
 * fire off two dozen parallel searches (e.g. hydrating a full rail of
 * artists) and the server starts returning errors with no CORS
 * headers, which browsers report as opaque "CORS" failures. This
 * queue caps in-flight requests and retries transient failures with
 * backoff so bursts of discovery lookups stay reliable.
 */
const BASE_MAX_CONCURRENT = 4;

// Circuit breaker: a burst of 403/429s means the server is already rate-limiting this
// client — throwing more concurrent requests at it during that window only deepens the
// block. When failures cluster, concurrency drops to 1 and stays there briefly so the
// queue backs off as a whole, then self-heals the moment a request succeeds again.
const BREAKER_TRIP_THRESHOLD = 3;
const BREAKER_COOLDOWN_MS = 4000;
let consecutiveRateLimits = 0;
let breakerTrippedUntil = 0;

function currentMaxConcurrent() {
  return Date.now() < breakerTrippedUntil ? 1 : BASE_MAX_CONCURRENT;
}

function recordRateLimit() {
  consecutiveRateLimits++;
  if (consecutiveRateLimits >= BREAKER_TRIP_THRESHOLD) {
    breakerTrippedUntil = Date.now() + BREAKER_COOLDOWN_MS;
  }
}

function recordSuccess() {
  consecutiveRateLimits = 0;
  breakerTrippedUntil = 0;
}

let active = 0;
const queue = [];

function next() {
  if (active >= currentMaxConcurrent() || !queue.length) return;
  active++;
  const { task, resolve, reject } = queue.shift();
  task()
    .then(resolve, reject)
    .finally(() => {
      active--;
      next();
    });
}

function enqueue(task) {
  return new Promise((resolve, reject) => {
    queue.push({ task, resolve, reject });
    next();
  });
}

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * iTunes' CDN occasionally caches a response's CORS header pinned to whatever
 * origin last requested that exact URL (e.g. a previous run on a different
 * local port) and keeps serving it — the browser then rejects every retry
 * identically since it's replaying the same poisoned cached response. Adding
 * a throwaway cache-busting param on retries forces a fresh edge fetch
 * without affecting our own response cache (which only retries hit this).
 */
function withCacheBuster(url, attempt) {
  const u = new URL(url);
  u.searchParams.set('_r', `${attempt}-${Date.now()}`);
  return u.toString();
}

/** Fetch through the shared concurrency queue, retrying transient failures with
 *  exponential backoff. Rate-limit responses (403/429) get one extra retry over plain
 *  network errors, since real-world recovery from an iTunes/Last.fm rate-limit window can
 *  take several attempts — and every 403/429 feeds the circuit breaker above so a burst
 *  backs the whole queue off instead of hammering a server that's already blocking it. */
export function throttledFetch(url, options, { retries = 4 } = {}) {
  return enqueue(async () => {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const attemptUrl = attempt === 0 ? url : withCacheBuster(url, attempt);
      try {
        const res = await fetch(attemptUrl, options);
        if (!res.ok && (res.status === 403 || res.status === 429)) {
          recordRateLimit();
          if (attempt < retries) {
            await wait(500 * 2 ** attempt);
            continue;
          }
        } else {
          recordSuccess();
        }
        return res;
      } catch (err) {
        lastError = err;
        if (attempt < retries) await wait(500 * 2 ** attempt);
      }
    }
    throw lastError || new Error(`Request failed: ${url}`);
  });
}
