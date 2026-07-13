/**
 * Result-quality helpers shared by the search/discovery layer:
 * ranking canonical artists above tribute/karaoke noise, filtering
 * non-studio track versions, and matching exact album releases.
 * Everything here works on real API fields (name, genre, track
 * count) — no fabricated scoring signals.
 */

const JUNK_ARTIST_PATTERN =
  /\b(karaoke|tribute( band)?|made famous by|in the style of|originally (performed|sung) by|sound-?alike|cover band|as made famous by|singalong|sing-along|backing track)\b/i;

const NON_MUSIC_GENRE_PATTERN = /\b(podcast|comedy|spoken word|audiobook)\b/i;

export function isJunkArtist(artist) {
  if (!artist?.name) return true;
  if (JUNK_ARTIST_PATTERN.test(artist.name)) return true;
  if (artist.genre && NON_MUSIC_GENRE_PATTERN.test(artist.genre)) return true;
  return false;
}

export function normalizeTitle(str) {
  return (str || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Ranks raw artist search results so the canonical artist (e.g. "Drake")
 * outranks near-miss namesakes (e.g. "Aubrey Drake Graham"), duplicate
 * catalog entries, and non-music noise — using only the query term and
 * each result's own name/genre, never invented popularity data.
 */
export function rankArtists(results, term) {
  const target = normalizeTitle(term);

  const scored = results
    .filter((a) => !isJunkArtist(a))
    .map((artist) => {
      const name = normalizeTitle(artist.name);
      let score = 5;
      if (name === target) score = 100;
      else if (name.startsWith(target)) score = 70;
      else if (target.startsWith(name)) score = 55;
      else if (name.includes(target)) score = 35;
      // Shorter, cleaner names break ties in favor of the "plain" canonical artist
      // over a longer variant (e.g. "Drake" over "Drake & Friends").
      score -= Math.min(name.length, 40) * 0.05;
      return { artist, score };
    })
    .sort((a, b) => b.score - a.score);

  // Dedupe exact-name repeats (regional catalog duplicates), keeping the highest-scored copy.
  const seen = new Set();
  const deduped = [];
  for (const { artist, score } of scored) {
    const key = normalizeTitle(artist.name);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push({ artist, score });
  }

  return deduped.map((d) => d.artist);
}

const JUNK_TRACK_PATTERN =
  /\b(re-?mix(es)?|mix(ed)?|mixshow|dj edit|club edit|live|karaoke|instrumental|radio edit|extended( version| mix)?|alternate( version| take)?|commentary|session|demo|a cappella|acapella|sped up|slowed( down)?|interlude|skit)\b/i;

const COMPILATION_ALBUM_PATTERN =
  /\b(greatest hits|the best of|anthology|essentials?|hits collection|number ones|the collection|super hits|the highlights|singles collection|very best|ultimate collection|definitive collection|complete hits|soundtrack|motion picture|music from and inspired by|original score)\b/i;

/** True for DJ mixes, live cuts, karaoke tracks, remixes, etc. — anything that isn't the studio single. */
export function isJunkTrack(track) {
  if (!track?.name) return true;
  if (JUNK_TRACK_PATTERN.test(track.name)) return true;
  // A studio-quality track title can still come from a junk compilation (a "Live at
  // Wembley" album, a karaoke collection, a "Greatest Hits" anthology) — check the
  // parent album name too, so we prefer the original studio-album appearance instead.
  if (track.albumName && (JUNK_TRACK_PATTERN.test(track.albumName) || COMPILATION_ALBUM_PATTERN.test(track.albumName))) return true;
  return false;
}

export function filterStudioTracks(tracks) {
  return tracks.filter((t) => !isJunkTrack(t));
}

const EDITION_KEYWORD_PATTERN =
  /\b(deluxe|expanded|remaster(ed)?|anniversary|special edition|bonus track|complete edition|super deluxe|collector'?s edition|platinum edition|gold edition)\b/i;

/**
 * Collapses reissues/deluxe-editions/remasters of the same release down to
 * one entry, preferring the earliest (original/canonical) release over
 * later reissues when both exist. iTunes sometimes lists a same-day plain
 * release alongside its deluxe edition with an identical release date —
 * when dates tie, prefer whichever raw title doesn't carry an edition
 * keyword, so "Nothing Was the Same" wins over "Nothing Was the Same
 * (Deluxe)" instead of the tie going to whatever the API happened to list
 * first.
 */
export function dedupeAlbumsByTitle(albums) {
  const byKey = new Map();
  albums.forEach((a) => {
    const key = normalizeAlbumKey(a.name);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, a);
      return;
    }
    const existingDate = new Date(existing.releaseDate || 0).getTime();
    const candidateDate = new Date(a.releaseDate || 0).getTime();
    if (candidateDate && existingDate && candidateDate === existingDate) {
      if (EDITION_KEYWORD_PATTERN.test(existing.name) && !EDITION_KEYWORD_PATTERN.test(a.name)) {
        byKey.set(key, a);
      }
      return;
    }
    if (candidateDate && (!existingDate || candidateDate < existingDate)) {
      byKey.set(key, a);
    }
  });
  return [...byKey.values()];
}

const EDITION_KEYWORDS = 'deluxe|expanded|remastered?|bonus track|anniversary|special|super deluxe|complete|platinum|collector\'?s|gold';

export function normalizeAlbumKey(name) {
  return (name || '')
    .toLowerCase()
    .replace(/\s*\+\s*["“].*$/, '') // strip bundle add-ons, e.g. `Album + "Bonus Documentary"`
    // Edition keywords wrapped in ()/[] — matched anywhere inside, not just as the first
    // word, so "(10 Year Anniversary Edition)" strips just as reliably as "(Deluxe)".
    .replace(new RegExp(`\\([^)]*\\b(${EDITION_KEYWORDS})\\b[^)]*\\)`, 'gi'), '')
    .replace(new RegExp(`\\[[^\\]]*\\b(${EDITION_KEYWORDS})\\b[^\\]]*\\]`, 'gi'), '')
    // Same edition suffixes again, but as trailing plain text rather than wrapped in
    // brackets — iTunes doesn't always use parentheses (e.g. "DAMN. COLLECTORS EDITION.")
    .replace(new RegExp(`\\.?\\s*[-:]?\\s*(${EDITION_KEYWORDS})\\s*edition\\.?\\s*$`, 'i'), '')
    .replace(/-\s*(single|ep)$/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function classifyRelease(album) {
  if (/-\s*(ep|single)$|\bep$|\(ep\)|\[ep\]/i.test(album.name || '')) return 'single';
  return album.trackCount && album.trackCount <= 3 ? 'single' : 'album';
}

// Catches alternate-edition releases that iTunes lists as their own distinct album entry
// (so title-dedup alone won't catch them) rather than a same-titled reissue — chopped &
// screwed editions, remix albums, instrumental/acapella albums, live albums that slipped
// past "Live" alone, etc.
const ALTERNATE_EDITION_PATTERN =
  /\b(chop\s*not\s*slop|chopnotslop|chopped( (not|and|&) (slopped|screwed))?|screwed( (and|&) chopped)?|instrumental version|acapella|a cappella version|remix(es|ed)?( album)?|the remixes|live at|live from|live in concert|live session|apple music live|unplugged|karaoke)\b/i;

/**
 * Fast, iTunes-only "is this a real studio album" heuristic — used where
 * MusicBrainz's authoritative but rate-limited (~1 req/sec) classification
 * isn't practical, such as scanning many artists at once for the homepage's
 * Featured Albums rail. A genuine studio album is full-length (not a
 * single/EP), within a realistic track-count range (anthologies/box sets
 * tend to run far longer than any single studio release), and not an
 * alternate-edition release (chopped & screwed, remix album, etc.).
 */
export function isLikelyStudioAlbum(album) {
  if (classifyRelease(album) !== 'album') return false;
  if (!album.trackCount || album.trackCount > 30) return false;
  if (ALTERNATE_EDITION_PATTERN.test(album.name)) return false;
  if (COMPILATION_ALBUM_PATTERN.test(album.name)) return false;
  return true;
}

/** Dedupes reissues/deluxe-duplicates, then keeps only likely studio albums. */
export function pickStudioAlbums(albums) {
  return dedupeAlbumsByTitle(albums).filter(isLikelyStudioAlbum);
}

/* ---------------- Top Songs ---------------- */

// A "(Clean)"/"(Explicit)"/"[Clean Version]" suffix marks two releases of the exact same
// recording — normalizeAlbumKey strips edition keywords (deluxe/remastered/etc.) but not
// this pair, so without stripping it separately a clean edit and its explicit original can
// both survive title-dedup as two distinct "top songs" entries.
const CLEAN_EXPLICIT_SUFFIX_PATTERN = /\s*[([]\s*(clean|explicit)(\s+version)?\s*[)\]]\s*$/i;

// iTunes frequently bakes featured-artist credits into the track title itself
// ("One Dance (feat. Wizkid & Kyla)"), while Last.fm's popularity rankings and an
// artist's own alternate listing of the same song almost never do. Left unstripped, this
// silently breaks two things at once: a genuinely popular track fails to match Last.fm's
// bare title (falls to the back of the ranking as if it were obscure) and an
// explicit/clean pair that differs only by whether the credit is baked into the title
// survives as two separate "duplicate" entries instead of collapsing to one. Stripped only
// for the *matching key* — the displayed title keeps the featured-artist credit.
const FEATURE_CREDIT_PATTERN = /\s*[([]\s*(?:feat\.?|featuring|with)\s+[^()[\]]+[)\]]\s*/gi;

export function normalizeTrackKey(name) {
  return normalizeAlbumKey((name || '').replace(FEATURE_CREDIT_PATTERN, ' ').replace(CLEAN_EXPLICIT_SUFFIX_PATTERN, ''));
}

/** Dedupes same-titled tracks — including Clean/Explicit edition duplicates — preferring
 *  the explicit/original studio version over a censored clean edit when both exist. The
 *  explicit version is the canonical release an artist actually put out, never something
 *  to deprioritize just because it's uncensored. */
export function dedupeTracksByTitle(tracks) {
  const byKey = new Map();
  tracks.forEach((t) => {
    const key = normalizeTrackKey(t.name);
    const existing = byKey.get(key);
    if (!existing || (t.explicit && !existing.explicit)) byKey.set(key, t);
  });
  return [...byKey.values()];
}

/**
 * Ranks an artist's real studio catalog into a "Top Songs" list from one candidate pool
 * (an artist-name search plus their own track lookup — the caller fetches both once,
 * regardless of whether Last.fm is configured, instead of one extra network round-trip
 * per candidate title). Keeps only tracks actually credited to this artist, filters to
 * studio recordings, dedupes clean/explicit + reissue duplicates, and — when a real
 * popularity ranking is supplied (Last.fm's top-tracks list) — reorders by matching
 * normalized titles against it, leaving anything Last.fm didn't rank in iTunes' own
 * relevance order at the end rather than dropping it.
 */
export function rankTopSongs(candidateTracks, artistId, { popularityOrder = [] } = {}) {
  const ownTracks = candidateTracks.filter((t) => String(t.artistId) === String(artistId));
  const studio = dedupeTracksByTitle(filterStudioTracks(ownTracks));

  if (!popularityOrder.length) return studio;

  const rank = new Map(popularityOrder.map((title, i) => [normalizeTrackKey(title), i]));
  return [...studio].sort((a, b) => {
    const ra = rank.has(normalizeTrackKey(a.name)) ? rank.get(normalizeTrackKey(a.name)) : Infinity;
    const rb = rank.has(normalizeTrackKey(b.name)) ? rank.get(normalizeTrackKey(b.name)) : Infinity;
    return ra - rb;
  });
}
