import { CONFIG } from '../config.js';
import { cached } from './cache.js';

const BASE = CONFIG.MUSICBRAINZ_BASE_URL;

/**
 * MusicBrainz asks unauthenticated clients to stay near 1 request/second —
 * this is a strict serial queue (not just a concurrency cap like the iTunes
 * throttle), since MB rate-limits per IP regardless of how many requests are
 * "in flight". Every MusicBrainz call funnels through here.
 */
let queue = Promise.resolve();
let lastRequestTime = 0;

function schedule(task) {
  const run = queue.then(async () => {
    const wait = CONFIG.MUSICBRAINZ_MIN_INTERVAL_MS - (Date.now() - lastRequestTime);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequestTime = Date.now();
    return task();
  });
  // Keep the chain alive even if one request fails — otherwise every request
  // queued after a failure would inherit its rejection and never run.
  queue = run.then(
    () => {},
    () => {}
  );
  return run;
}

async function get(path, params = {}) {
  const url = new URL(`${BASE}${path}`);
  url.searchParams.set('fmt', 'json');
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  });
  return schedule(async () => {
    const res = await fetch(url.toString());
    if (!res.ok) throw new Error(`MusicBrainz request failed: ${res.status}`);
    return res.json();
  });
}

const JUNK_DISAMBIGUATION_PATTERN = /karaoke|tribute|cover band|made famous|in the style of|sound-?alike|instrumental version/i;

/**
 * Resolves an artist name to MusicBrainz's canonical entry — filtering out
 * tribute/karaoke acts and preferring an exact-name match — the same way
 * `curate.js` ranks iTunes results, but backed by MusicBrainz's editorially
 * maintained artist database instead of a raw text search index.
 */
export async function findCanonicalArtist(name) {
  if (!name?.trim()) return null;
  const query = `artist:"${name.replace(/"/g, '\\"')}"`;

  const data = await cached(
    'mb-search-artist',
    { name },
    () => get('/artist', { query, limit: 8 }),
    { longTtl: true }
  ).catch(() => null);
  if (!data) return null;

  const candidates = (data.artists || []).filter((a) => {
    if (a.type === 'Character') return false;
    if (a.disambiguation && JUNK_DISAMBIGUATION_PATTERN.test(a.disambiguation)) return false;
    return true;
  });
  if (!candidates.length) return null;

  const target = name.trim().toLowerCase();
  // MB's own `score` field already ranks by relevance; only override its order
  // when there's a literal exact-name match further down the list.
  const exact = candidates.find((a) => a.name.toLowerCase() === target);
  const best = exact || candidates[0];

  return {
    mbid: best.id,
    name: best.name,
    type: best.type || null,
    disambiguation: best.disambiguation || null,
    score: Number(best.score) || 0,
  };
}

// Release-group secondary types that mean "not a plain studio album" even
// when the primary type is "Album" — compilations, live albums, remix
// albums, soundtracks, mixtapes, DJ mixes and demos all get excluded.
const NON_STUDIO_SECONDARY_TYPES = new Set([
  'Compilation',
  'Live',
  'Remix',
  'Soundtrack',
  'Mixtape/Street',
  'DJ-mix',
  'Demo',
  'Spokenword',
  'Interview',
  'Audio drama',
]);

function isStudioAlbumReleaseGroup(rg) {
  if (rg['primary-type'] !== 'Album') return false;
  const secondary = rg['secondary-types'] || [];
  return !secondary.some((t) => NON_STUDIO_SECONDARY_TYPES.has(t));
}

/**
 * Fetches an artist's full release-group catalog from MusicBrainz and
 * classifies each as a studio album or not, using MusicBrainz's own
 * editorial primary/secondary-type taxonomy — far more reliable than
 * guessing from iTunes track counts alone. Cached for a week since a
 * discography's classification essentially never changes day to day.
 */
export async function getReleaseGroups(mbid) {
  if (!mbid) return [];
  const data = await cached(
    'mb-release-groups',
    { mbid },
    () => get('/release-group', { artist: mbid, limit: 100 }),
    { longTtl: true }
  ).catch(() => null);
  if (!data) return [];

  return (data['release-groups'] || []).map((rg) => ({
    mbid: rg.id,
    title: rg.title,
    firstReleaseDate: rg['first-release-date'] || null,
    primaryType: rg['primary-type'] || null,
    secondaryTypes: rg['secondary-types'] || [],
    isStudioAlbum: isStudioAlbumReleaseGroup(rg),
  }));
}

/** Just the studio albums, oldest first. */
export async function getStudioAlbumTitles(mbid) {
  const releaseGroups = await getReleaseGroups(mbid);
  return releaseGroups
    .filter((rg) => rg.isStudioAlbum)
    .sort((a, b) => new Date(a.firstReleaseDate || 0) - new Date(b.firstReleaseDate || 0));
}

/**
 * Reads an artist's outbound URL relationships to find their Wikidata and
 * Wikipedia links — MusicBrainz volunteers curate these, so a Wikidata QID
 * or Wikipedia page title sourced this way is exact, unlike guessing a
 * Wikipedia title from a plain name search.
 */
export async function getArtistLinks(mbid) {
  if (!mbid) return { wikidataId: null, wikipediaTitle: null };
  const data = await cached(
    'mb-artist-rels',
    { mbid },
    () => get(`/artist/${mbid}`, { inc: 'url-rels' }),
    { longTtl: true }
  ).catch(() => null);
  if (!data) return { wikidataId: null, wikipediaTitle: null };

  const relations = data.relations || [];
  const wikidataUrl = relations.find((r) => r.type === 'wikidata')?.url?.resource;
  const wikipediaUrl = relations.find((r) => r.type === 'wikipedia')?.url?.resource;

  const wikidataId = wikidataUrl ? wikidataUrl.split('/').pop() : null;
  const wikipediaTitle = wikipediaUrl ? decodeURIComponent(wikipediaUrl.split('/wiki/').pop() || '').replace(/_/g, ' ') : null;

  return { wikidataId, wikipediaTitle };
}
