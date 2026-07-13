import { CONFIG } from '../config.js';
import { cached } from './cache.js';
import { throttledFetch } from './throttle.js';
import { rankArtists } from '../core/curate.js';

const BASE = CONFIG.ITUNES_BASE_URL;

async function get(path, params) {
  const url = new URL(`${BASE}${path}`);
  url.searchParams.set('country', CONFIG.ITUNES_COUNTRY);
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  });

  const res = await throttledFetch(url.toString());
  if (!res.ok) throw new Error(`iTunes request failed: ${res.status}`);
  return res.json();
}

function normalizeArtist(raw) {
  return {
    id: raw.artistId,
    name: raw.artistName,
    genre: raw.primaryGenreName || null,
    url: raw.artistLinkUrl || null,
    type: 'artist',
  };
}

// Default artwork size for normal card/list display — big enough to look sharp on a
// retina ~250px card, small enough not to waste bandwidth downloading a 1200px image
// for a 170px rail thumbnail. Hero/full-bleed contexts explicitly re-upscale further
// via upscaleArtwork(url, HERO_ARTWORK_SIZE) once they actually need it.
const CARD_ARTWORK_SIZE = 500;
export const HERO_ARTWORK_SIZE = 1400;

function normalizeAlbum(raw) {
  return {
    id: raw.collectionId,
    name: raw.collectionName,
    artistId: raw.artistId,
    artistName: raw.artistName,
    artwork: upscaleArtwork(raw.artworkUrl100, CARD_ARTWORK_SIZE),
    releaseDate: raw.releaseDate,
    genre: raw.primaryGenreName || null,
    trackCount: raw.trackCount || null,
    copyright: raw.copyright || null,
    price: raw.collectionPrice ?? null,
    url: raw.collectionViewUrl || null,
    type: 'album',
  };
}

function normalizeTrack(raw) {
  return {
    id: raw.trackId,
    name: raw.trackName,
    artistId: raw.artistId,
    artistName: raw.artistName,
    albumId: raw.collectionId,
    albumName: raw.collectionName,
    artwork: upscaleArtwork(raw.artworkUrl100, CARD_ARTWORK_SIZE),
    duration: raw.trackTimeMillis || null,
    trackNumber: raw.trackNumber || null,
    previewUrl: raw.previewUrl || null,
    genre: raw.primaryGenreName || null,
    releaseDate: raw.releaseDate || null,
    explicit: raw.trackExplicitness === 'explicit',
    url: raw.trackViewUrl || null,
    type: 'song',
  };
}

/** Upscale iTunes' default 100x100 artwork to a larger, sharper size. */
export function upscaleArtwork(url, size = CARD_ARTWORK_SIZE) {
  if (!url) return null;
  return url.replace(/\/\d+x\d+bb\.(jpg|png)$/, `/${size}x${size}bb.$1`);
}

export async function searchArtists(term, limit = 12) {
  if (!term?.trim()) return [];
  // Over-fetch raw candidates so ranking has real alternatives to prefer the
  // canonical artist from (e.g. "Drake" over "Aubrey Drake Graham" or a
  // karaoke/tribute act) instead of just trusting iTunes' first result.
  const fetchLimit = Math.min(Math.max(limit * 3, 25), 50);
  const data = await cached('search-artist', { term, fetchLimit }, () =>
    get('/search', { term, entity: 'musicArtist', limit: fetchLimit })
  );
  const raw = (data.results || []).map(normalizeArtist).filter((a) => a.id && a.name);
  return rankArtists(raw, term).slice(0, limit);
}

export async function searchAlbums(term, limit = 12) {
  if (!term?.trim()) return [];
  const data = await cached('search-album', { term, limit }, () =>
    get('/search', { term, entity: 'album', limit })
  );
  return (data.results || []).map(normalizeAlbum);
}

export async function searchSongs(term, limit = 12) {
  if (!term?.trim()) return [];
  const data = await cached('search-song', { term, limit }, () =>
    get('/search', { term, entity: 'song', limit })
  );
  return (data.results || []).map(normalizeTrack);
}

/**
 * Runs all three searches independently — a single failed request (rate limit,
 * dropped connection) must never blank out the other two, which have nothing to
 * do with it. Each slot degrades to an empty array on failure instead of taking
 * the whole result down with it.
 */
export async function searchAll(term, limitEach = 8) {
  const [artists, albums, songs] = await Promise.allSettled([
    searchArtists(term, limitEach),
    searchAlbums(term, limitEach),
    searchSongs(term, limitEach),
  ]);
  return {
    artists: artists.status === 'fulfilled' ? artists.value : [],
    albums: albums.status === 'fulfilled' ? albums.value : [],
    songs: songs.status === 'fulfilled' ? songs.value : [],
  };
}

export async function getArtistAlbums(artistId, limit = 40) {
  const data = await cached('artist-albums', { artistId, limit }, () =>
    get('/lookup', { id: artistId, entity: 'album', limit })
  );
  const items = (data.results || []).filter((r) => r.wrapperType === 'collection');
  return items
    .map(normalizeAlbum)
    .filter((a) => a.name)
    .sort((a, b) => new Date(a.releaseDate) - new Date(b.releaseDate));
}

export async function getArtistSongs(artistId, limit = 25) {
  // Deliberately omits `sort=recent` — for artists with an active "Official DJ Mixed"
  // compilation series (common for heavily-streamed hip-hop catalogs), sorting by
  // recency surfaces almost nothing but remix/mix versions and buries the real catalog.
  // iTunes' default lookup order doesn't have that problem.
  const data = await cached('artist-songs', { artistId, limit }, () =>
    get('/lookup', { id: artistId, entity: 'song', limit })
  );
  return (data.results || []).filter((r) => r.wrapperType === 'track').map(normalizeTrack);
}

export async function getArtistById(artistId) {
  const data = await cached('artist-info', { artistId }, () => get('/lookup', { id: artistId }));
  const raw = (data.results || [])[0];
  return raw ? normalizeArtist(raw) : null;
}

export async function getAlbumWithTracks(albumId) {
  const data = await cached('album-tracks', { albumId }, () =>
    get('/lookup', { id: albumId, entity: 'song' })
  );
  const results = data.results || [];
  const collection = results.find((r) => r.wrapperType === 'collection');
  const tracks = results
    .filter((r) => r.wrapperType === 'track')
    .map(normalizeTrack)
    .sort((a, b) => (a.trackNumber || 0) - (b.trackNumber || 0));
  return {
    album: collection ? normalizeAlbum(collection) : null,
    tracks,
  };
}
