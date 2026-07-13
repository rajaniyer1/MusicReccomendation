import { searchArtists, searchSongs, getArtistAlbums } from '../api/itunes.js';
import { getTagTopArtists } from '../api/lastfm.js';
import { cached } from '../api/cache.js';
import { pickStudioAlbums, filterStudioTracks } from './curate.js';
import { sample, pickRandom } from './utils.js';

/**
 * Card-hydration + mood-content layer: resolves plain artist names into real iTunes
 * records/artwork for grids and rails. Scored, multi-signal "why should you listen to
 * this" recommendations (similar artists, same-genre, related discoveries, similar
 * albums/songs) live in core/recommend.js, not here — keeping this module to cheap,
 * iTunes-only lookups is what keeps a 14-artist mood grid or search results page from
 * firing a MusicBrainz/Wikipedia-scale burst of requests per card.
 */

/**
 * Resolves a plain artist name (from a curated seed list) into a full iTunes artist
 * record plus its studio-album pool in one pass, so callers that need both (e.g. Mood
 * pages building an artist grid *and* an album rail from the same seed list) don't pay
 * for a second round of "look this artist up" network calls. Neither iTunes nor Last.fm's
 * open tier expose licensed artist photography, so the most recent studio album's cover
 * stands in as the artist's visual — that's what a listener would actually recognize,
 * over whatever iTunes happens to list last (often a remix EP or single).
 */
export async function hydrateArtistWithAlbums(name) {
  const results = await searchArtists(name, 1);
  const artist = results[0];
  if (!artist) return null;

  const albums = await getArtistAlbums(artist.id, 12).catch(() => []);
  const studioAlbums = pickStudioAlbums(albums);
  const pool = studioAlbums.length ? studioAlbums : albums;
  const art = pool.at(-1)?.artwork || pool[0]?.artwork || null;

  return { artist: { ...artist, artwork: art }, studioAlbums };
}

export async function hydrateArtist(name) {
  const result = await hydrateArtistWithAlbums(name);
  return result?.artist || null;
}

/**
 * `onEach` fires as soon as each artist resolves (not once the whole batch is done) so a
 * caller can paint results progressively instead of waiting on the slowest one — the
 * returned array is still in original name-order for stable caching downstream.
 */
export async function hydrateArtists(names, { limit, onEach } = {}) {
  const slice = limit ? names.slice(0, limit) : names;
  const settled = await Promise.allSettled(
    slice.map(async (name) => {
      const artist = await hydrateArtist(name);
      if (artist) onEach?.(artist);
      return artist;
    })
  );
  return settled.filter((r) => r.status === 'fulfilled' && r.value).map((r) => r.value);
}

/** Same progressive-callback shape as {@link hydrateArtists}, but keeps each artist's
 *  studio-album pool alongside it instead of discarding it after picking cover art. */
export async function hydrateArtistsWithAlbums(names, { limit, onEach } = {}) {
  const slice = limit ? names.slice(0, limit) : names;
  const settled = await Promise.allSettled(
    slice.map(async (name) => {
      const result = await hydrateArtistWithAlbums(name);
      if (result) onEach?.(result);
      return result;
    })
  );
  return settled.filter((r) => r.status === 'fulfilled' && r.value).map((r) => r.value);
}

/**
 * Genuinely lesser-known picks for a mood — Last.fm's tag-based community
 * rankings when available, blended with the mood's own curated `deepCuts`
 * (never falling back to the mainstream `seedArtists`, which would just
 * re-show the "Popular picks" rail under a "hidden gems" label).
 *
 * Returns the *full* hydrated pool (cached long-TTL), not pre-sliced to a display
 * count — callers (pages/mood.js) pick a fresh weighted-random subset from this pool
 * on every page view, so repeat visits feel varied without paying for a second
 * network round-trip.
 */
export async function getHiddenGemsForMood(mood, poolLimit = 18) {
  return cached(
    'mood-gems',
    { moodId: mood.id, poolLimit },
    async () => {
      const tagArtists = await getTagTopArtists(mood.tag, 24).catch(() => []);
      const pool = [...(mood.deepCuts || []), ...tagArtists.map((a) => a.name)];
      const unique = [...new Set(pool)];
      return hydrateArtists(unique, { limit: poolLimit });
    },
    { longTtl: true }
  );
}

/**
 * The full "Popular picks" artist grid plus a "Albums for this mood" pool, fetched in one
 * pass via {@link hydrateArtistsWithAlbums} (one search + one album lookup per artist,
 * shared between both sections) and cached for a week — moods are static enough that a
 * repeat visit should be instant, not re-pay a dozen-plus API round-trips every time.
 * `onEach` only fires on a genuine cache miss, so callers get progressive rendering on a
 * cold load and an instant full paint on a warm one.
 */
export async function getMoodArtistsAndAlbums(mood, { onEach } = {}) {
  return cached(
    'mood-artists-albums',
    { moodId: mood.id },
    () => hydrateArtistsWithAlbums(mood.seedArtists, { limit: mood.seedArtists.length, onEach }),
    { longTtl: true }
  );
}

/**
 * Real, playable studio tracks for a mood — searched per seed artist, filtered to studio
 * versions with a preview, deduped, and capped. Cached for a week for the same reason as
 * {@link getMoodArtistsAndAlbums}; `onEach` streams each newly-found track in as soon as
 * it's resolved so the list fills in rather than appearing all at once at the end.
 */
export async function getMoodSongs(mood, { limit = 10, onEach } = {}) {
  return cached(
    'mood-songs',
    { moodId: mood.id, limit },
    async () => {
      const seen = new Set();
      const collected = [];
      await Promise.allSettled(
        mood.seedArtists.slice(0, 8).map(async (name) => {
          const results = await searchSongs(name, 3).catch(() => []);
          const studio = filterStudioTracks(results).filter((s) => s.previewUrl);
          for (const track of studio) {
            if (collected.length >= limit) return;
            const key = `${track.artistName}:${track.name}`.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            collected.push(track);
            onEach?.(track);
          }
        })
      );
      return collected;
    },
    { longTtl: true }
  );
}

/**
 * A fresh, randomized "Featured Albums" pick on every load: shuffles the
 * eligible artist pool, resolves each candidate's real discography, and
 * takes one studio album (never a single/EP/compilation/deluxe-duplicate)
 * per artist — so the section never repeats itself and never leans on more
 * than one release from the same artist.
 */
export async function getRandomFeaturedAlbums(artistPool, count = 6) {
  const shuffled = sample(artistPool, artistPool.length);
  const candidates = shuffled.slice(0, count + 5); // headroom in case some artists yield nothing

  const settled = await Promise.allSettled(
    candidates.map(async (name) => {
      const artists = await searchArtists(name, 1);
      const artist = artists[0];
      if (!artist) return null;
      const albums = await getArtistAlbums(artist.id, 60);
      const studioAlbums = pickStudioAlbums(albums);
      return studioAlbums.length ? pickRandom(studioAlbums) : null;
    })
  );

  const picks = settled.filter((r) => r.status === 'fulfilled' && r.value).map((r) => r.value);

  // A joint album (e.g. "Her Loss" by Drake & 21 Savage) can legitimately turn up as the
  // pick for either collaborating artist if both are in the pool — dedupe by album id so
  // the exact same release never appears twice in one rail.
  const seen = new Set();
  const unique = picks.filter((album) => {
    if (seen.has(album.id)) return false;
    seen.add(album.id);
    return true;
  });

  return unique.slice(0, count);
}
