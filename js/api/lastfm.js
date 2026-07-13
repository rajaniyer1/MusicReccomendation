import { CONFIG, HAS_LASTFM } from '../config.js';
import { cached } from './cache.js';
import { throttledFetch } from './throttle.js';

async function call(method, params) {
  if (!HAS_LASTFM()) return null;

  const url = new URL(CONFIG.LASTFM_BASE_URL);
  url.searchParams.set('method', method);
  url.searchParams.set('api_key', CONFIG.LASTFM_API_KEY);
  url.searchParams.set('format', 'json');
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  });

  try {
    const res = await throttledFetch(url.toString());
    if (!res.ok) return null;
    const data = await res.json();
    if (data.error) return null;
    return data;
  } catch {
    return null;
  }
}

function stripHtml(str) {
  if (!str) return '';
  return str.replace(/<a[^>]*>.*?<\/a>/gis, '').replace(/<[^>]+>/g, '').trim();
}

/** Rich biography, tags and stats for an artist, or null if unavailable. */
export async function getArtistInfo(artistName) {
  if (!artistName) return null;
  return cached('lfm-artist-info', { artistName }, async () => {
    const data = await call('artist.getinfo', { artist: artistName, autocorrect: 1 });
    const artist = data?.artist;
    if (!artist) return null;
    return {
      name: artist.name,
      bio: stripHtml(artist.bio?.content) || null,
      bioSummary: stripHtml(artist.bio?.summary) || null,
      published: artist.bio?.published || null,
      listeners: artist.stats ? Number(artist.stats.listeners) : null,
      playcount: artist.stats ? Number(artist.stats.playcount) : null,
      tags: (artist.tags?.tag || []).map((t) => t.name),
      similar: (artist.similar?.artist || []).map((a) => ({ name: a.name, image: pickImage(a.image) })),
      onTour: artist.ontour === '1',
    };
  });
}

export async function getSimilarArtists(artistName, limit = 12) {
  if (!artistName) return [];
  return cached('lfm-similar', { artistName, limit }, async () => {
    const data = await call('artist.getsimilar', { artist: artistName, autocorrect: 1, limit });
    return (data?.similarartists?.artist || []).map((a) => ({
      name: a.name,
      match: Number(a.match) || 0,
      image: pickImage(a.image),
    }));
  });
}

export async function getTopTags(artistName, limit = 8) {
  if (!artistName) return [];
  return cached('lfm-toptags', { artistName, limit }, async () => {
    const data = await call('artist.gettoptags', { artist: artistName, autocorrect: 1 });
    return (data?.toptags?.tag || []).slice(0, limit).map((t) => t.name);
  });
}

export async function getArtistTopTracks(artistName, limit = 10) {
  if (!artistName) return [];
  return cached('lfm-toptracks', { artistName, limit }, async () => {
    const data = await call('artist.gettoptracks', { artist: artistName, autocorrect: 1, limit });
    return (data?.toptracks?.track || []).map((t) => ({
      name: t.name,
      playcount: Number(t.playcount) || 0,
      listeners: Number(t.listeners) || 0,
    }));
  });
}

export async function getTagTopArtists(tag, limit = 20) {
  if (!tag) return [];
  return cached('lfm-tag-artists', { tag, limit }, async () => {
    const data = await call('tag.gettopartists', { tag, limit });
    return (data?.topartists?.artist || []).map((a) => ({ name: a.name, image: pickImage(a.image) }));
  });
}

/** Real "similar songs" — Last.fm's track-level similarity graph, keyed off one seed
 *  track (usually an album's most prominent song). Returns [] gracefully without a key. */
export async function getSimilarTracks(artistName, trackName, limit = 10) {
  if (!artistName || !trackName) return [];
  return cached('lfm-similar-tracks', { artistName, trackName, limit }, async () => {
    const data = await call('track.getsimilar', { artist: artistName, track: trackName, autocorrect: 1, limit });
    return (data?.similartracks?.track || []).map((t) => ({
      name: t.name,
      artistName: t.artist?.name || '',
      match: Number(t.match) || 0,
    }));
  });
}

export async function getAlbumInfo(artistName, albumName) {
  if (!artistName || !albumName) return null;
  return cached('lfm-album-info', { artistName, albumName }, async () => {
    const data = await call('album.getinfo', { artist: artistName, album: albumName, autocorrect: 1 });
    const album = data?.album;
    if (!album) return null;
    return {
      summary: stripHtml(album.wiki?.summary) || null,
      tags: (album.tags?.tag || []).map((t) => t.name),
      listeners: album.listeners ? Number(album.listeners) : null,
    };
  });
}

function pickImage(images) {
  if (!Array.isArray(images)) return null;
  const large = images.find((i) => i.size === 'extralarge') || images.at(-1);
  const url = large?.['#text'];
  return url && url.trim() ? url : null;
}
