/**
 * RJMusic — configuration
 *
 * iTunes Search API requires NO key and powers search, artist lookup,
 * album/track data and 30-second preview clips.
 *
 * Last.fm is optional. Without a key RJMusic still works fully on iTunes
 * data alone, but similar-artist recommendations, tags/moods and Top Songs
 * ranking are much richer with it enabled.
 *
 * HOW TO GET A KEY (free, instant):
 *   1. https://www.last.fm/api/account/create
 *   2. Copy the "API key" value
 *   3. Paste it below as LASTFM_API_KEY
 *
 * Never commit a real key to a public repo if you'd rather keep it
 * private — Last.fm's free tier key is safe for client-side/static use
 * (it is a read-only public key, the same model Last.fm itself uses in
 * browser apps), but you can also leave it blank and RJMusic will
 * silently fall back to iTunes-only mode.
 *
 * MusicBrainz and Wikipedia/Wikidata need NO key at all — both are free,
 * open, CORS-enabled public APIs. They're used as background enrichment
 * layers (canonical discography classification, biography, artist
 * photography) that upgrade the page after the fast iTunes/Last.fm content
 * has already rendered, never as something the user waits on.
 */
export const CONFIG = {
  LASTFM_API_KEY: '0262b6ee83eaf7466844567d26ef876d', // <-- paste your Last.fm API key here
  LASTFM_BASE_URL: 'https://ws.audioscrobbler.com/2.0/',
  ITUNES_BASE_URL: 'https://itunes.apple.com',
  MUSICBRAINZ_BASE_URL: 'https://musicbrainz.org/ws/2',
  WIKIPEDIA_BASE_URL: 'https://en.wikipedia.org/w/api.php',
  WIKIPEDIA_REST_URL: 'https://en.wikipedia.org/api/rest_v1',
  WIKIDATA_BASE_URL: 'https://www.wikidata.org/w/api.php',

  // Country storefront for iTunes results
  ITUNES_COUNTRY: 'US',

  // Cache lifetime for most API responses, in ms (30 minutes)
  CACHE_TTL: 30 * 60 * 1000,

  // MusicBrainz asks that unauthenticated clients stay at ~1 request/second —
  // this is enforced by a dedicated queue, not just a suggestion.
  MUSICBRAINZ_MIN_INTERVAL_MS: 1100,
};

export const HAS_LASTFM = () => Boolean(CONFIG.LASTFM_API_KEY && CONFIG.LASTFM_API_KEY.trim().length > 0);
