import { getSimilarArtists, getTopTags, getTagTopArtists, getSimilarTracks } from '../api/lastfm.js';
import { searchArtists, searchSongs, getArtistAlbums } from '../api/itunes.js';
import { hydrateArtists } from './discovery.js';
import { filterStudioTracks, pickStudioAlbums } from './curate.js';
import { bucketAndShuffle, weightedShuffle } from './blend.js';
import { MOODS } from '../data/moods.js';
import { FEATURED_ARTISTS, TRENDING_ARTISTS, HIDDEN_GEMS, NEW_DISCOVERIES } from '../data/seeds.js';
import {
  reasonForCollaborator,
  reasonForMoodOverlap,
  reasonForStrongMatch,
  reasonForTagCorroboration,
  reasonForDiscovery,
} from '../data/reasons.js';

/**
 * The recommendation engine — "why should you listen to this next", combining
 * several real signals instead of trusting one API's similar-artist response:
 *
 *   - Last.fm's similar-artist match score (real fan-overlap data)
 *   - Last.fm's tag-based top-artists pool for the seed's own top tag (a second,
 *     independent corroborating signal — a candidate appearing in *both* pools
 *     is a stronger connection than either alone)
 *   - Real "feat." collaborators (passed in by the caller, already parsed from
 *     the artist's own track titles) — a direct, factual connection, always
 *     shown first, never scored/shuffled away
 *   - Mood co-occurrence — free signal from RJMusic's own curated mood pools
 *     (data/moods.js): an artist sharing a mood with the seed artist is a real,
 *     if editorial, connection, and costs no extra network call
 *   - A "mainstream" prior from the homepage's own featured/trending pools —
 *     used only to decide the popular/strong-match/discovery split, never to
 *     suppress a genuinely relevant discovery pick
 *   - Genre string equality, kept as the last-resort fallback for artists with
 *     no Last.fm data and no mood placement at all
 *
 * Deliberately reuses signals the app is *already* fetching rather than adding
 * new per-candidate network calls — Last.fm/iTunes rate-limit hard under bursty
 * concurrent load, and a "smarter" engine that multiplies request volume would
 * make the app less reliable, not more discovery-focused.
 */

const WEIGHTS = { lastfmMatch: 0.4, inTagPool: 0.2, moodOverlap: 0.15, mainstream: 0.1, genreMatch: 0.15 };

function key(name) {
  return (name || '').trim().toLowerCase();
}

function scoreCandidate(c) {
  return (
    WEIGHTS.lastfmMatch * c.lastfmMatch +
    WEIGHTS.inTagPool * (c.inTagPool ? 1 : 0) +
    WEIGHTS.moodOverlap * (c.moodOverlap ? 1 : 0) +
    WEIGHTS.mainstream * (c.mainstream ? 1 : 0) +
    WEIGHTS.genreMatch * (c.genreMatch ? 1 : 0)
  );
}

function reasonForCandidate(c, { seedName, baseTag, genre }) {
  if (c.moodOverlap) return reasonForMoodOverlap(c.moodNames[0]);
  if (c.lastfmMatch >= 0.5) return reasonForStrongMatch(seedName);
  if (c.inTagPool && baseTag) return reasonForTagCorroboration(baseTag);
  if (c.genreMatch && genre) return `Shares the ${genre} genre`;
  return reasonForDiscovery();
}

async function gatherArtistSignals(seedName) {
  const [similar, baseTags] = await Promise.all([
    getSimilarArtists(seedName, 30).catch(() => []),
    getTopTags(seedName, 5).catch(() => []),
  ]);
  const tagArtists = baseTags.length ? await getTagTopArtists(baseTags[0], 30).catch(() => []) : [];
  return { similar, baseTags, tagArtists };
}

function buildCandidateMap({ seedName, similar, tagArtists }) {
  const map = new Map();
  const seedKey = key(seedName);

  const ensure = (name) => {
    const k = key(name);
    if (!k || k === seedKey) return null;
    if (!map.has(k)) {
      map.set(k, { name, lastfmMatch: 0, inTagPool: false, moodOverlap: false, moodNames: [], mainstream: false, genreMatch: false });
    }
    return map.get(k);
  };

  similar.forEach((s) => {
    const c = ensure(s.name);
    if (c) c.lastfmMatch = Math.max(c.lastfmMatch, s.match || 0);
  });
  tagArtists.forEach((a) => {
    const c = ensure(a.name);
    if (c) c.inTagPool = true;
  });

  return { map, ensure };
}

/** Free signal, no network cost: artists sharing a curated mood pool with the seed. */
function applyMoodOverlap(map, ensure, seedName) {
  const seedKey = key(seedName);
  MOODS.forEach((mood) => {
    if (!mood.seedArtists.some((n) => key(n) === seedKey)) return;
    mood.seedArtists.forEach((name) => {
      if (key(name) === seedKey) return;
      const c = ensure(name) || map.get(key(name));
      if (!c) return;
      c.moodOverlap = true;
      if (!c.moodNames.includes(mood.label)) c.moodNames.push(mood.label);
    });
  });
}

/** Free signal, no network cost: membership in the homepage's editorial mainstream pools. */
function applyMainstreamPrior(map) {
  const mainstreamSet = new Set([...FEATURED_ARTISTS, ...TRENDING_ARTISTS].map(key));
  map.forEach((c) => {
    c.mainstream = mainstreamSet.has(key(c.name));
  });
}

/**
 * "If you like [Artist], you'll like…" — the core artist recommendation surface, used
 * by Artist pages, Album pages and the Discovery page alike. Returns a bucketed,
 * weighted-randomized mix of popular / strong-match / discovery picks, each carrying a
 * reason tied to the actual signal that surfaced it.
 */
/**
 * Does all the actual signal-gathering/hydration work exactly once — Last.fm calls, mood/
 * mainstream priors, genre fallback, iTunes hydration — and returns a scored, hydrated
 * candidate pool. Kept separate from bucket *selection* (below) so a caller that needs more
 * than one view of the same artist's recommendations (the Discovery page wants both a
 * balanced Similar Artists rail and a discovery-biased Hidden Gems rail) can build the pool
 * once and pick from it twice, instead of re-running the same Last.fm/tag/mood gathering
 * and iTunes hydration for each rail.
 */
async function buildRecommendationPool(seedName, { limit = 8, excludeNames = [], collaboratorNames = [], genre = null } = {}) {
  const { similar, baseTags, tagArtists } = await gatherArtistSignals(seedName);
  const { map, ensure } = buildCandidateMap({ seedName, similar, tagArtists });
  applyMoodOverlap(map, ensure, seedName);

  // Sparse signal (no Last.fm key configured, and no mood placement) — widen the pool
  // via a genre search so the engine still has real candidates to blend, not just an
  // empty list. This is the no-Last.fm fallback path, kept as strong as the scoring
  // model allows.
  let seedGenre = genre;
  if (map.size < 6) {
    seedGenre = seedGenre || (await searchArtists(seedName, 1).catch(() => []))[0]?.genre || null;
    if (seedGenre) {
      const genreMatches = await searchArtists(seedGenre, limit + 14).catch(() => []);
      genreMatches.forEach((a) => {
        const c = ensure(a.name);
        if (c) c.genreMatch = true;
      });
    }
  }

  applyMainstreamPrior(map);

  const excluded = new Set([...excludeNames, ...collaboratorNames, seedName].map(key));
  const candidates = [...map.values()]
    .filter((c) => !excluded.has(key(c.name)))
    .map((c) => ({ key: key(c.name), c, score: scoreCandidate(c) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit + 14); // headroom for hydration misses (an obscure name iTunes can't resolve)

  // Independent of each other — hydrating the candidate pool and hydrating the pinned
  // collaborator list are both plain iTunes lookups with no shared dependency, so they run
  // concurrently rather than one waiting on the other.
  const [hydrated, hydratedCollaborators] = await Promise.all([
    hydrateArtists(
      candidates.map((c) => c.c.name),
      { limit: candidates.length }
    ),
    collaboratorNames.length ? hydrateArtists(collaboratorNames, { limit: collaboratorNames.length }) : Promise.resolve([]),
  ]);
  const hydratedByKey = new Map(hydrated.map((a) => [key(a.name), a]));

  const items = candidates
    .filter((cand) => hydratedByKey.has(cand.key))
    .map((cand) => ({ key: cand.key, artist: hydratedByKey.get(cand.key), score: cand.score, c: cand.c }));

  const pinned = hydratedCollaborators.map((artist) => ({ key: key(artist.name), artist }));

  return { items, pinned, baseTags, seedGenre };
}

function pickFromPool({ items, pinned, baseTags, seedGenre }, { seedName, limit = 8 } = {}) {
  const picked = bucketAndShuffle(items, {
    score: (i) => i.score,
    isMainstream: (i) => i.c?.mainstream,
    limit,
    pinned,
  });

  return picked.map((i) =>
    i.c
      ? { artist: i.artist, reason: reasonForCandidate(i.c, { seedName, baseTag: baseTags[0], genre: seedGenre }) }
      : { artist: i.artist, reason: reasonForCollaborator() }
  );
}

export async function getArtistRecommendations(seedName, { limit = 8, excludeNames = [], collaboratorNames = [], genre = null } = {}) {
  if (!seedName) return [];
  const pool = await buildRecommendationPool(seedName, { limit, excludeNames, collaboratorNames, genre });
  return pickFromPool(pool, { seedName, limit });
}

/**
 * "Hidden Gems" — deliberately *not* sourced from the blended scoring engine above.
 * Verified live against a real superstar seed (Drake): even biased almost entirely toward
 * its "discovery" bucket, the engine still surfaced Kendrick Lamar, J. Cole, Travis Scott —
 * real, relevant matches, but not remotely "hidden". Two root causes, both structural: (1)
 * Last.fm's similarity graph for a top-tier star is itself dominated by other top-tier
 * stars, and (2) RJMusic's own mood pools are deliberately curated mainstream-first (per
 * product spec), so "shares a mood with the seed artist" is actually anti-correlated with
 * obscurity for a famous seed, not correlated with it.
 *
 * Genuine obscurity needs a genuinely different signal: the editorially-curated `deepCuts`
 * pool of whichever moods the seed artist belongs to (real "lesser-known" picks, hand-kept
 * separate from those moods' mainstream `seedArtists`), topped up from RJMusic's own
 * `HIDDEN_GEMS`/`NEW_DISCOVERIES` pools when that's thin — the same pattern already used
 * for Mood pages' own Hidden Gems section, applied here at the artist level.
 */
export async function getHiddenGemRecommendations(seedName, { limit = 8, excludeNames = [] } = {}) {
  const relatedMoods = getRelatedMoodsForArtist(seedName, 6);
  const deepCutPool = [...new Set(relatedMoods.flatMap((m) => m.deepCuts || []))];
  const pool = [...new Set([...deepCutPool, ...HIDDEN_GEMS, ...NEW_DISCOVERIES])];

  const excluded = new Set([...excludeNames, seedName].map(key));
  const names = pool.filter((n) => !excluded.has(key(n)));

  const hydrated = await hydrateArtists(names, { limit: limit + 10 });
  return weightedShuffle(hydrated)
    .slice(0, limit)
    .map((artist) => ({ artist, reason: reasonForDiscovery() }));
}

/** "More From This Artist" — other real studio albums by the seed artist themselves, not a
 *  recommendation of someone else. A different flavor of "what's next" than the rest of
 *  this module, but the same instinct: always give the user somewhere concrete to go. */
export async function getMoreFromArtist(artistId, { limit = 6, excludeAlbumIds = [] } = {}) {
  if (!artistId) return [];
  const albums = await getArtistAlbums(artistId, 40).catch(() => []);
  const studioAlbums = pickStudioAlbums(albums);
  const excluded = new Set(excludeAlbumIds.map(String));
  return studioAlbums
    .filter((a) => !excluded.has(String(a.id)))
    .reverse() // most recent first
    .slice(0, limit);
}

/** "Continue Your Music Journey" — a free, no-network signal: moods this artist already
 *  belongs to in RJMusic's own curated pools, so exploration has somewhere concrete to go
 *  next beyond "another artist like this one". */
export function getRelatedMoodsForArtist(artistName, limit = 4) {
  const seedKey = key(artistName);
  return MOODS.filter((m) => m.seedArtists.some((n) => key(n) === seedKey)).slice(0, limit);
}

/**
 * "Same genre" — a narrower, more literal genre/tag connection than the main blended
 * engine above, used where the product wants "more of this exact sound" rather than a
 * broader curated mix (e.g. the Artist page's dedicated Same Genre rail).
 */
export async function getGenreRecommendations(genre, excludeNames = [], limit = 6) {
  if (!genre) return [];

  // Same fixed limit as gatherArtistSignals' own getTagTopArtists call — when this genre
  // is the seed artist's own top tag (the common case: callers pass `model.tags[0]`), the
  // two calls share one cache entry/in-flight request instead of each paying for its own
  // round-trip to the same Last.fm data.
  const tagArtists = await getTagTopArtists(genre, 30).catch(() => []);
  let names = tagArtists.map((a) => a.name);
  if (!names.length) {
    const matches = await searchArtists(genre, limit + 10).catch(() => []);
    names = matches.map((a) => a.name);
  }

  const excluded = new Set(excludeNames.map(key));
  const filtered = names.filter((n) => !excluded.has(key(n)));
  const hydrated = await hydrateArtists(filtered, { limit: limit + 10 });
  const shuffled = weightedShuffle(hydrated).slice(0, limit);
  return shuffled.map((artist) => ({ artist, reason: `Shares the ${genre} genre` }));
}

/** One representative studio album from each already-computed artist recommendation,
 *  carrying the same reason. Shared by getAlbumRecommendations and getDiscoveryBundle so
 *  a page needing both artist and album recs (the Discovery page) only resolves the
 *  artist-recommendation signal pool once, not once per rail. Exported so other pages
 *  needing the same "artists + one album each" combination (the Album page's sidebar) can
 *  reuse it too, instead of resolving the artist-recommendation pool a second time. */
export async function albumsFromArtistRecs(artistRecs, limit) {
  const settled = await Promise.all(
    artistRecs.map(async ({ artist, reason }) => {
      const albums = await getArtistAlbums(artist.id, 40).catch(() => []);
      const studioAlbums = pickStudioAlbums(albums);
      const album = studioAlbums.length ? studioAlbums[studioAlbums.length - 1] : null; // most recent studio album
      return album ? { album, reason } : null;
    })
  );
  return settled.filter(Boolean).slice(0, limit);
}

/** One real track from each already-computed artist recommendation — the fallback path
 *  when there's no Last.fm track-level similarity data to seed from. */
async function songsFromArtistRecs(artistRecs, limit) {
  const picks = await Promise.all(
    artistRecs.map(({ artist, reason }) =>
      searchSongs(artist.name, 5)
        .then((results) => {
          const ownStudio = filterStudioTracks(results.filter((r) => String(r.artistId) === String(artist.id))).filter(
            (r) => r.previewUrl
          );
          const track = ownStudio[0] || null;
          return track ? { track, reason } : null;
        })
        .catch(() => null)
    )
  );
  return picks.filter(Boolean).slice(0, limit);
}

/** Resolves Last.fm's track-level similarity list to playable iTunes tracks. */
async function resolveSimilarTracks(similar, trackName, limit) {
  const resolved = await Promise.all(
    similar.map((s) =>
      searchSongs(`${s.name} ${s.artistName}`, 5)
        .then((results) => {
          const studio = filterStudioTracks(results).filter((r) => r.previewUrl);
          return studio[0] || results.find((r) => r.previewUrl) || null;
        })
        .catch(() => null)
    )
  );
  const seen = new Set();
  const unique = resolved.filter((t) => {
    if (!t || seen.has(t.id)) return false;
    seen.add(t.id);
    return true;
  });
  return unique.slice(0, limit).map((track) => ({ track, reason: `Similar sound to "${trackName}"` }));
}

/** "If you liked this album, try…" — one representative studio album from each of the
 *  seed artist's blended recommendations, carrying the same reason. */
export async function getAlbumRecommendations(artistName, limit = 6) {
  const artistRecs = await getArtistRecommendations(artistName, { limit: limit + 3 }).catch(() => []);
  return albumsFromArtistRecs(artistRecs, limit);
}

/** "Similar songs" — real track-level similarity from Last.fm, seeded off one track,
 *  falling back to one track from each blended artist recommendation. */
export async function getSongRecommendations(artistName, trackName, limit = 6) {
  const similar = trackName ? await getSimilarTracks(artistName, trackName, limit + 4).catch(() => []) : [];
  if (similar.length) {
    const resolved = await resolveSimilarTracks(similar, trackName, limit);
    if (resolved.length) return resolved;
  }

  const artistRecs = await getArtistRecommendations(artistName, { limit: 6 }).catch(() => []);
  return songsFromArtistRecs(artistRecs, limit);
}

/**
 * The full Discovery page bundle — Similar Artists, Albums You May Like, Songs You Should
 * Hear, More From This Artist, Hidden Gems and Continue Your Music Journey in one call,
 * each independently degrading (a failed lookup never blanks the others) since this is the
 * first thing a user sees after searching.
 *
 * Builds the artist-recommendation signal pool exactly once (see buildRecommendationPool)
 * and everything that can run concurrently does — Hidden Gems draws from a different,
 * editorially-curated signal (see getHiddenGemRecommendations) so it's fetched alongside
 * the pool build rather than after it.
 */
export async function getDiscoveryBundle(artist, limit = 6) {
  const [pool, ownSongs, moreFromArtist, hiddenGemsRaw] = await Promise.all([
    buildRecommendationPool(artist.name, { limit: limit + 3 }),
    searchSongs(artist.name, 10).catch(() => []),
    getMoreFromArtist(artist.id, { limit }).catch(() => []),
    getHiddenGemRecommendations(artist.name, { limit: limit + 6 }).catch(() => []),
  ]);

  const artistRecs = pickFromPool(pool, { seedName: artist.name, limit });
  // No overlap with the main rail — no re-run of the mainstream rail under a new label.
  const shownIds = new Set(artistRecs.map(({ artist: a }) => String(a.id)));
  const hiddenGems = hiddenGemsRaw.filter(({ artist: a }) => !shownIds.has(String(a.id))).slice(0, limit);

  const ownStudio = filterStudioTracks(ownSongs.filter((s) => String(s.artistId) === String(artist.id))).filter(
    (s) => s.previewUrl
  );
  const seedTrack = ownStudio[0] || ownSongs.find((s) => s.previewUrl);

  // Album recs and the similar-tracks lookup are independent of each other — both only
  // depend on data already resolved above, so they run concurrently rather than one
  // waiting on the other.
  const [albumRecs, similarTracks] = await Promise.all([
    albumsFromArtistRecs(artistRecs, limit),
    seedTrack ? getSimilarTracks(artist.name, seedTrack.name, limit + 4).catch(() => []) : Promise.resolve([]),
  ]);

  let songRecs = similarTracks.length ? await resolveSimilarTracks(similarTracks, seedTrack.name, limit) : [];
  if (!songRecs.length) songRecs = await songsFromArtistRecs(artistRecs, limit);

  const relatedMoods = getRelatedMoodsForArtist(artist.name);

  return {
    artistRecs: artistRecs.slice(0, limit),
    albumRecs,
    songRecs,
    hiddenGems,
    moreFromArtist,
    relatedMoods,
  };
}
