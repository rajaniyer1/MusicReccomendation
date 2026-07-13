import { getArtistAlbums, getArtistSongs } from '../api/itunes.js';
import { getArtistInfo, getArtistTopTracks } from '../api/lastfm.js';
import { findCanonicalArtist, getStudioAlbumTitles, getArtistLinks } from '../api/musicbrainz.js';
import { findArtistSummary, getArtistMilestones, getWikidataInfluences } from '../api/wikipedia.js';
import { extractCollaborators } from './collaborators.js';
import { dedupeAlbumsByTitle, normalizeAlbumKey, classifyRelease } from './curate.js';
import { formatYear } from './utils.js';

/**
 * The canonical artist model — resolves one artist across iTunes, Last.fm, MusicBrainz
 * and Wikipedia/Wikidata into a single, consistent object with explicit precedence rules
 * for every field that can come from more than one source. This is what Artist pages and
 * the Discovery page build on, so a name/bio/photo/discography never disagrees with
 * itself depending on which rail happens to render it.
 *
 * Deliberately fetched in the same three tiers the Artist page already renders in — this
 * is a merge/precedence layer over the existing progressive-loading network calls, not a
 * new one-shot "wait for everything" fetch, which would regress the page's perceived speed.
 * Card grids/rails (search results, mood pages, home rails) intentionally do NOT go through
 * this model — they use the lightweight iTunes-only hydration in core/discovery.js, since
 * running a MusicBrainz+Wikipedia merge per card in a 14-artist grid would reproduce the
 * exact API rate-limit bursts this refactor is fixing elsewhere.
 */

/** Tier 1 — fast, always-available iTunes data: discography, own songs, primary genre. */
export async function getArtistCore(artistId) {
  const [albums, songsRaw] = await Promise.all([
    getArtistAlbums(artistId, 60).catch(() => []),
    getArtistSongs(artistId, 50).catch(() => []),
  ]);
  // iTunes' "recent tracks for this artist id" lookup mixes in tracks where this artist is
  // only a guest feature on someone else's song — keep only tracks they're the lead on.
  const songs = songsRaw.filter((s) => String(s.artistId) === String(artistId));
  const genre = albums[0]?.genre || songs[0]?.genre || null;
  const name = albums[0]?.artistName || songs[0]?.artistName || null;
  return { albums, songs, genre, name };
}

/** Tier 2 — Last.fm enrichment (bio, tags, stats, on-tour flag). Optional; empty without a key. */
export async function getArtistEnrichment(name) {
  return getArtistInfo(name).catch(() => null);
}

/**
 * Tier 3 — MusicBrainz (canonical id, editorially-verified studio albums, outbound links)
 * and Wikipedia/Wikidata (real photo, prose bio, dated milestones, "influenced by").
 * Deliberately backgrounded/deferred by callers (whenIdle) since every field here only
 * ever upgrades content that's already on screen from tiers 1–2.
 */
export async function getArtistDeepEnrichment(name) {
  const canonical = await findCanonicalArtist(name).catch(() => null);

  const [studioAlbums, links] = await Promise.all([
    canonical ? getStudioAlbumTitles(canonical.mbid).catch(() => []) : Promise.resolve([]),
    canonical
      ? getArtistLinks(canonical.mbid).catch(() => ({ wikidataId: null, wikipediaTitle: null }))
      : Promise.resolve({ wikidataId: null, wikipediaTitle: null }),
  ]);

  const wikiSummary = await findArtistSummary(name, { knownTitle: links.wikipediaTitle }).catch(() => null);

  const [milestones, influences] = await Promise.all([
    wikiSummary ? getArtistMilestones(wikiSummary.title).catch(() => ({ milestones: [], achievements: [] })) : Promise.resolve({ milestones: [], achievements: [] }),
    wikiSummary?.wikidataId ? getWikidataInfluences(wikiSummary.wikidataId).catch(() => []) : Promise.resolve([]),
  ]);

  // Too few MB-verified studio albums to trust over the iTunes trackCount heuristic —
  // title mismatches between the two catalogs happen at the edges.
  const verifiedStudioAlbumKeys = studioAlbums.length >= 2 ? new Set(studioAlbums.map((rg) => normalizeAlbumKey(rg.title))) : null;

  return { canonical, verifiedStudioAlbumKeys, wikiSummary, milestones: milestones.milestones, achievements: milestones.achievements, influences };
}

const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Picks the artwork used for the hero portrait/collage when no real artist photo exists.
 * Full studio albums tend to have more deliberate, iconic cover art than a random single,
 * so those lead, most-recent-first; singles/song artwork only fill in remaining slots.
 */
function pickHeroArtworks(albums, songs) {
  const studioAlbums = albums.filter((a) => classifyRelease(a) === 'album');
  // Same release era (within ~2 weeks) often includes same-day companion EPs/singles —
  // prefer whichever has the most tracks there (reliably the "main" release) before
  // falling back to plain recency.
  const ranked = [...studioAlbums].sort((a, b) => {
    const dateDiff = new Date(b.releaseDate) - new Date(a.releaseDate);
    if (Math.abs(dateDiff) > TWO_WEEKS_MS) return dateDiff;
    return (b.trackCount || 0) - (a.trackCount || 0);
  });

  const fromStudioAlbums = ranked.map((a) => a.artwork).filter(Boolean);
  const fromSingles = albums
    .filter((a) => classifyRelease(a) === 'single')
    .slice()
    .reverse()
    .map((a) => a.artwork)
    .filter(Boolean);
  const fromSongs = songs.map((s) => s.artwork).filter(Boolean);
  const unique = [...new Set([...fromStudioAlbums, ...fromSingles, ...fromSongs])];
  return unique.slice(0, 6);
}

const RECOGNITION_PATTERN =
  /[^.!?]*\b(grammy|billboard|platinum|gold[- ]certified|number[- ]one|no\.\s?1|award|chart-topping|multi-platinum)\b[^.!?]*[.!?]/gi;

function extractRecognition(text) {
  if (!text) return [];
  const matches = [...text.matchAll(RECOGNITION_PATTERN)].map((m) => m[0].trim());
  return [...new Set(matches)].slice(0, 2);
}

/** Honest, data-driven fallback overview for artists without an editorial biography —
 *  a summary of facts RJMusic actually has, never a fabricated life story. */
function synthesizeOverview(name, { genre, albums }) {
  const debutYear = formatYear(albums[0]?.releaseDate);
  const latestYear = formatYear(albums.at(-1)?.releaseDate);
  const count = albums.length;
  if (!debutYear && !genre) return null;

  let text = name;
  text += genre ? ` is an artist working primarily in ${genre}` : ' is an artist';
  if (debutYear) text += `, with a recorded catalog stretching back to ${debutYear}`;
  text += '.';
  if (count) {
    text += ` RJMusic has tracked ${count} release${count === 1 ? '' : 's'} from them`;
    text += latestYear && latestYear !== debutYear ? `, most recently in ${latestYear}.` : '.';
  }
  return text;
}

/**
 * Pure merge function — explicit precedence for every field that can come from more than
 * one source, called once each tier resolves. Never fetches anything itself.
 */
export function buildCanonicalArtist({ id, name, core, enrichment, deep = null }) {
  const albums = core?.albums || [];
  const songs = core?.songs || [];
  const genre = core?.genre || null;

  const realBio = enrichment?.bio || enrichment?.bioSummary || null;
  const wikiExtract = deep?.wikiSummary?.extract || null;
  const bio = realBio || wikiExtract || synthesizeOverview(name, { genre, albums });
  const bioSource = realBio ? 'lastfm' : wikiExtract ? 'wikipedia' : 'synthesized';

  const recognition = [...extractRecognition(realBio), ...(deep?.achievements || [])].slice(0, 2);

  const tags = enrichment?.tags?.length ? enrichment.tags : [genre].filter(Boolean);

  const collaborators = extractCollaborators(songs, name);

  const discography = dedupeAlbumsByTitle(albums);
  const verifiedStudioAlbumKeys = deep?.verifiedStudioAlbumKeys || null;
  const studioAlbums = verifiedStudioAlbumKeys
    ? discography.filter((a) => verifiedStudioAlbumKeys.has(normalizeAlbumKey(a.name)))
    : discography.filter((a) => classifyRelease(a) === 'album');

  const heroArt = pickHeroArtworks(albums, songs);
  // A real photo always wins; otherwise the best studio-album art stands in so the hero
  // and any card built from this model never renders an empty tile.
  const image = deep?.wikiSummary?.image || heroArt[0] || null;

  return {
    id,
    mbid: deep?.canonical?.mbid || null,
    name: name || deep?.canonical?.name || 'Unknown Artist',
    genre,
    tags: tags.slice(0, 6),
    bio,
    bioSource,
    bioSummary: enrichment?.bioSummary || null,
    bioPublished: enrichment?.published || null,
    recognition,
    image,
    heroArt,
    listeners: enrichment?.listeners ?? null,
    playcount: enrichment?.playcount ?? null,
    onTour: enrichment?.onTour ?? false,
    albums: { all: discography, studio: studioAlbums },
    songs,
    collaborators,
    similarRaw: enrichment?.similar || [],
    influences: deep?.influences || [],
    milestones: deep?.milestones || [],
    wikipedia: deep?.wikiSummary ? { title: deep.wikiSummary.title, url: deep.wikiSummary.url } : null,
    verifiedStudioAlbumKeys,
  };
}
