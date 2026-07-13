/**
 * localStorage-backed personal library: favorites, recently viewed,
 * search history and discovery history. No backend, no accounts —
 * everything lives on-device.
 */

const KEYS = {
  FAV_ARTISTS: 'rjmusic:favorites:artists',
  FAV_ALBUMS: 'rjmusic:favorites:albums',
  RECENT_VIEWED: 'rjmusic:recent:viewed',
  RECENT_SEARCHES: 'rjmusic:recent:searches',
  DISCOVERY_HISTORY: 'rjmusic:discovery:history',
  IDENTITY: 'rjmusic:identity',
};

const LIMITS = {
  RECENT_VIEWED: 24,
  RECENT_SEARCHES: 16,
  DISCOVERY_HISTORY: 40,
};

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable (private mode / quota) — fail silently
  }
}

function upsertUnique(list, item, idFn, limit) {
  const filtered = list.filter((x) => idFn(x) !== idFn(item));
  filtered.unshift(item);
  return limit ? filtered.slice(0, limit) : filtered;
}

/* ---------------- Favorites ---------------- */

export function getFavoriteArtists() {
  return read(KEYS.FAV_ARTISTS, []);
}

export function isFavoriteArtist(id) {
  return getFavoriteArtists().some((a) => String(a.id) === String(id));
}

export function toggleFavoriteArtist(artist) {
  const list = getFavoriteArtists();
  const exists = list.some((a) => String(a.id) === String(artist.id));
  const next = exists
    ? list.filter((a) => String(a.id) !== String(artist.id))
    : upsertUnique(list, { ...artist, savedAt: Date.now() }, (x) => x.id);
  write(KEYS.FAV_ARTISTS, next);
  return !exists;
}

export function getFavoriteAlbums() {
  return read(KEYS.FAV_ALBUMS, []);
}

export function isFavoriteAlbum(id) {
  return getFavoriteAlbums().some((a) => String(a.id) === String(id));
}

export function toggleFavoriteAlbum(album) {
  const list = getFavoriteAlbums();
  const exists = list.some((a) => String(a.id) === String(album.id));
  const next = exists
    ? list.filter((a) => String(a.id) !== String(album.id))
    : upsertUnique(list, { ...album, savedAt: Date.now() }, (x) => x.id);
  write(KEYS.FAV_ALBUMS, next);
  return !exists;
}

/* ---------------- Recently viewed ---------------- */

export function getRecentlyViewed() {
  return read(KEYS.RECENT_VIEWED, []);
}

export function addRecentlyViewed(item) {
  const list = getRecentlyViewed();
  const next = upsertUnique(
    list,
    { ...item, viewedAt: Date.now() },
    (x) => `${x.type}:${x.id}`,
    LIMITS.RECENT_VIEWED
  );
  write(KEYS.RECENT_VIEWED, next);
}

/* ---------------- Search history ---------------- */

export function getSearchHistory() {
  return read(KEYS.RECENT_SEARCHES, []);
}

export function addSearchHistory(term) {
  if (!term?.trim()) return;
  const list = getSearchHistory();
  const next = upsertUnique(
    list,
    { term: term.trim(), searchedAt: Date.now() },
    (x) => x.term.toLowerCase(),
    LIMITS.RECENT_SEARCHES
  );
  write(KEYS.RECENT_SEARCHES, next);
}

export function clearSearchHistory() {
  write(KEYS.RECENT_SEARCHES, []);
}

/* ---------------- Discovery history ---------------- */

export function getDiscoveryHistory() {
  return read(KEYS.DISCOVERY_HISTORY, []);
}

export function addDiscoveryHistory(item) {
  const list = getDiscoveryHistory();
  const next = upsertUnique(
    list,
    { ...item, discoveredAt: Date.now() },
    (x) => `${x.type}:${x.id}`,
    LIMITS.DISCOVERY_HISTORY
  );
  write(KEYS.DISCOVERY_HISTORY, next);
}

/* ---------------- Music identity ---------------- */

export function saveIdentity(result) {
  write(KEYS.IDENTITY, { ...result, savedAt: Date.now() });
}

export function getIdentity() {
  return read(KEYS.IDENTITY, null);
}

/* ---------------- Bulk ---------------- */

export function clearAllLibraryData() {
  Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
}
