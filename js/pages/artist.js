import { renderNavbar } from '../components/navbar.js';
import { renderFooter } from '../components/footer.js';
import { mountNowPlayingBar, playPreview } from '../components/player.js';
import { trackRow } from '../components/trackRow.js';
import { artistCard, albumCard, railSection, skeletonRailSection } from '../components/cards.js';
import { el, lazyImage, preloadImage } from '../core/dom.js';
import { getParam, formatCount, formatYear, whenIdle } from '../core/utils.js';
import { applyAmbientAccent } from '../core/color.js';
import { toggleFavoriteArtist, isFavoriteArtist, addRecentlyViewed } from '../core/storage.js';
import { showToast } from '../components/toast.js';
import { renderTimeline } from '../components/timeline.js';
import { observeReveals } from '../components/reveal.js';
import { searchSongs } from '../api/itunes.js';
import { getArtistTopTracks } from '../api/lastfm.js';
import { HAS_LASTFM } from '../config.js';
import { hydrateArtists } from '../core/discovery.js';
import { getArtistRecommendations, getGenreRecommendations, getHiddenGemRecommendations } from '../core/recommend.js';
import { normalizeAlbumKey, classifyRelease as classifyAlbum, rankTopSongs } from '../core/curate.js';
import { getArtistCore, getArtistEnrichment, getArtistDeepEnrichment, buildCanonicalArtist } from '../core/artistModel.js';
import { installErrorBoundary } from '../core/errorBoundary.js';

installErrorBoundary();
renderNavbar('artist');
renderFooter();
mountNowPlayingBar();

const artistId = getParam('id');
const artistNameParam = getParam('name');

if (!artistId) {
  document.getElementById('artistMain').innerHTML = `
    <div class="container section state-panel">
      <h2 class="display-3">No artist selected</h2>
      <p class="text-faint">Head back and search for someone to explore.</p>
      <a href="search.html" class="btn btn--primary" style="margin-top:16px">Search RJMusic</a>
    </div>`;
  throw new Error('Missing artist id');
}

boot();

async function boot() {
  // Loading priority (per product spec): (1) name + main image + basic info,
  // (2) top songs + albums, (3) biography/story, (4) similar artists, (5) everything else.
  // Tier 1+2 of the canonical artist model (core/artistModel.js) cover (1)-(3); tier 3
  // (MusicBrainz + Wikipedia) is deferred to whenIdle and only ever upgrades content
  // that's already on screen, never blocks it.
  const corePromise = getArtistCore(artistId);
  // The URL almost always already carries a name (every search/discovery/mood link passes
  // ?name=) — when it does, Last.fm enrichment can start immediately instead of waiting on
  // iTunes' core fetch to resolve one first, cutting the tier-1+tier-2 wait roughly in half
  // on the common path. Only genuinely falls back to waiting on `core` when the URL doesn't
  // carry a name (a bare artist.html?id= link).
  const enrichmentPromise = artistNameParam ? getArtistEnrichment(artistNameParam) : corePromise.then((c) => getArtistEnrichment(c.name));

  const core = await corePromise;
  const name = artistNameParam || core.name || 'Unknown Artist';
  document.title = `${name} — RJMusic`;
  document.getElementById('artistName').textContent = name;

  const enrichment = await enrichmentPromise;
  let model = buildCanonicalArtist({ id: artistId, name, core, enrichment });

  if (model.heroArt[0]) preloadImage(model.heroArt[0]);
  if (!core.albums.length && !core.songs.length && !enrichment) {
    document.getElementById('emptyDataNotice').hidden = false;
  }

  renderHero(model);
  renderStats(model);
  renderTopSongs(model);
  renderDiscography(model);
  renderBio(model);
  renderStory(model);

  addRecentlyViewed({ type: 'artist', id: artistId, name, artwork: model.heroArt[0] || null, subtitle: model.genre });

  whenIdle(async () => {
    // Skeleton shape for every rail below, shown immediately — each one either fills in
    // with real content or the section collapses (if that particular lookup comes back
    // empty) as its sequential lookup resolves, so nothing sits blank while "loading".
    showRailSkeleton('similarSection', 'Similar artists', `If you like ${name}…`);
    showRailSkeleton('sameGenreSection', 'Same genre', null, 8);
    showRailSkeleton('hiddenGemsSection', 'Hidden gems', 'Lesser-known picks worth the first listen', 8);

    const collaboratorNames = await renderCollaborators(model);
    const shownNames = await renderSimilar(model, collaboratorNames);
    // A specific Last.fm tag ("glam rock", "art rock"…) makes for a far more meaningful
    // "same genre" match than iTunes' single coarse genre category when one's available.
    const genreSeed = model.tags[0] || model.genre;
    const allExcluded = [...collaboratorNames, ...shownNames, name];
    const sameGenreNames = await renderSameGenre({ genre: genreSeed, excludeNames: allExcluded });
    renderHiddenGems(model, [...allExcluded, ...sameGenreNames]);

    const deep = await getArtistDeepEnrichment(name).catch(() => null);
    if (!deep) return;
    model = buildCanonicalArtist({ id: artistId, name, core, enrichment, deep });
    applyDeepEnrichment(model, deep);
  });
}

/* ---------------- Hero ---------------- */

function renderHero(model) {
  const portrait = document.getElementById('artistPortrait');
  portrait.classList.remove('skeleton', 'skeleton--circle');
  portrait.append(lazyImage(model.heroArt[0] || null, model.name, '', { eager: true }));

  const collage = document.getElementById('artistCollage');
  const tiles = model.heroArt.length ? model.heroArt : [null, null, null];
  collage.replaceChildren(...tiles.slice(0, 6).map((src) => lazyImage(src, '')));

  document.getElementById('artistEyebrow').textContent = model.onTour ? 'Currently touring' : 'Artist';

  const genresMount = document.getElementById('artistGenres');
  genresMount.replaceChildren(...model.tags.slice(0, 5).map((t) => el('span', { class: 'chip' }, t)));

  // Always resolve an ambient accent, even with zero artwork — core/color.js already
  // falls back to the brand violet for a null image, so a brand-new/obscure artist still
  // gets a deliberate color instead of an unset CSS var and empty collage tiles.
  applyAmbientAccent(model.heroArt[0] || null);

  const favBtn = document.getElementById('favoriteArtistBtn');
  const setFavState = (active) => {
    favBtn.classList.toggle('is-active', active);
    favBtn.querySelector('span').textContent = active ? 'Saved' : 'Save artist';
  };
  setFavState(isFavoriteArtist(artistId));
  favBtn.addEventListener('click', () => {
    const nowActive = toggleFavoriteArtist({ id: artistId, name: model.name, artwork: model.heroArt[0] || null, genre: model.genre });
    setFavState(nowActive);
    showToast(nowActive ? `Saved ${model.name} to your library` : `Removed ${model.name} from your library`, {
      icon: nowActive ? 'heart' : 'check',
    });
  });
}

/* ---------------- Stats / Career Overview ---------------- */

function renderStats(model) {
  const section = document.getElementById('statsSection');
  const debutYear = formatYear(model.albums.all[0]?.releaseDate);
  const releaseCount = model.albums.all.length;

  const cards = [
    debutYear
      ? el('div', { class: 'stat-card glass' }, [
          el('div', { class: 'stat-card__value' }, debutYear),
          el('div', { class: 'stat-card__label' }, 'Active since'),
        ])
      : null,
    releaseCount
      ? el('div', { class: 'stat-card glass' }, [
          el('div', { class: 'stat-card__value' }, String(releaseCount)),
          el('div', { class: 'stat-card__label' }, `Release${releaseCount === 1 ? '' : 's'} on record`),
        ])
      : null,
    model.genre
      ? el('div', { class: 'stat-card glass' }, [
          el('div', { class: 'stat-card__value' }, model.genre),
          el('div', { class: 'stat-card__label' }, 'Primary genre'),
        ])
      : null,
    model.listeners
      ? el('div', { class: 'stat-card glass' }, [
          el('div', { class: 'stat-card__value' }, formatCount(model.listeners)),
          el('div', { class: 'stat-card__label' }, 'Listeners via Last.fm'),
        ])
      : null,
    model.playcount
      ? el('div', { class: 'stat-card glass' }, [
          el('div', { class: 'stat-card__value' }, formatCount(model.playcount)),
          el('div', { class: 'stat-card__label' }, 'Scrobbles via Last.fm'),
        ])
      : null,
    model.onTour
      ? el('div', { class: 'stat-card glass' }, [
          el('div', { class: 'stat-card__value' }, '●'),
          el('div', { class: 'stat-card__label' }, 'Currently touring'),
        ])
      : null,
  ].filter(Boolean);

  if (!cards.length) return;
  section.hidden = false;
  section.append(el('div', { class: 'stat-row' }, cards));
}

/* ---------------- Bio ---------------- */

function renderBio(model) {
  const section = document.getElementById('bioSection');
  section.hidden = false;

  const isReal = model.bioSource !== 'synthesized';

  if (!model.bio) {
    section.append(
      el('div', { class: 'bio-panel glass' }, [
        el('p', { class: 'eyebrow' }, 'Biography'),
        el('p', { class: 'text-faint', style: 'margin-top:10px' }, 'Biography unavailable — we don’t have enough reliable data on this artist yet.'),
      ])
    );
    return;
  }

  const panel = el('div', { class: 'bio-panel glass' }, [
    el('p', { class: 'eyebrow' }, isReal ? 'Biography' : 'Overview'),
    el('p', { class: `bio-panel__text ${isReal ? '' : 'is-expanded'}`.trim(), id: 'bioText' }, model.bio),
    isReal ? el('button', { class: 'bio-panel__toggle', id: 'bioToggle' }, 'Read more') : null,
  ]);

  if (model.recognition.length) {
    panel.append(
      el(
        'div',
        { class: 'bio-panel__recognition' },
        model.recognition.map((line) => el('p', { class: 'bio-panel__recognition-item' }, `“${line}”`))
      )
    );
  }

  section.append(panel);

  const toggle = panel.querySelector('#bioToggle');
  if (toggle) {
    const bioText = panel.querySelector('#bioText');
    toggle.addEventListener('click', () => {
      const expanded = bioText.classList.toggle('is-expanded');
      toggle.textContent = expanded ? 'Read less' : 'Read more';
    });
  }
}

/* ---------------- Top songs ---------------- */

/**
 * One broad candidate search plus the artist's own track lookup (already fetched in
 * getArtistCore), ranked into "Top Songs" by core/curate.js's rankTopSongs — real studio
 * recordings only, clean/explicit duplicates collapsed to the explicit/original release,
 * reordered by Last.fm popularity when a key is configured. A single unified path instead
 * of two divergent ones, and far fewer network calls than resolving each candidate title
 * individually.
 */
async function renderTopSongs(model) {
  const section = document.getElementById('topSongsSection');
  const list = document.getElementById('topSongsList');
  section.hidden = false;

  // Independent fetches — a slow/rate-limited iTunes candidate search must never hold up
  // the Last.fm popularity ranking (or vice versa), since neither depends on the other.
  const [searched, topTracks] = await Promise.all([
    searchSongs(model.name, 50).catch(() => []),
    HAS_LASTFM() ? getArtistTopTracks(model.name, 15).catch(() => []) : Promise.resolve([]),
  ]);
  const candidates = [...searched, ...model.songs];
  const popularityOrder = topTracks.map((t) => t.name);

  const tracks = rankTopSongs(candidates, artistId, { popularityOrder }).slice(0, 8);

  if (!tracks.length) {
    section.hidden = true;
    return;
  }

  list.replaceChildren(...tracks.map((t, i) => trackRow(t, { index: i + 1, showArt: true })));

  document.getElementById('shuffleTopSongsBtn').addEventListener('click', (e) => {
    e.preventDefault();
    const withPreview = tracks.find((t) => t.previewUrl);
    if (withPreview) playPreview(withPreview);
    document.getElementById('topSongsSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

/* ---------------- Discography ---------------- */

let repaintDiscography = null;
let mbVerifiedAlbumKeys = null;

function renderDiscography(model) {
  const section = document.getElementById('albumsSection');
  const grid = document.getElementById('albumsGrid');
  if (!model.albums.all.length) return;
  section.hidden = false;

  // Discography/Album/Single filter views always lead with the most recent release —
  // the separate Career Timeline below is what stays oldest-first.
  const discography = [...model.albums.all].sort((a, b) => new Date(b.releaseDate) - new Date(a.releaseDate));
  const paint = (filter) => {
    // Once MusicBrainz confirms the real studio-album list in the background, the
    // "Albums" tab switches to that authoritative set instead of the trackCount
    // heuristic — still rendered with real iTunes artwork/ids/preview data.
    const filtered =
      filter === 'all'
        ? discography
        : filter === 'album' && mbVerifiedAlbumKeys
        ? discography.filter((a) => mbVerifiedAlbumKeys.has(normalizeAlbumKey(a.name)))
        : discography.filter((a) => classifyAlbum(a) === filter);
    grid.replaceChildren(...filtered.map((a) => albumCard(a)));
    if (!filtered.length) grid.replaceChildren(el('p', { class: 'text-faint' }, 'Nothing in this category yet.'));
  };
  repaintDiscography = paint;

  document.getElementById('discogTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    [...e.currentTarget.children].forEach((c) => c.classList.toggle('is-active', c === btn));
    paint(btn.dataset.filter);
  });

  paint('all');
}

/* ---------------- Artist story timeline ---------------- */

function evenSample(list, maxEntries) {
  if (list.length <= maxEntries) return list;
  const step = (list.length - 1) / (maxEntries - 1);
  const indices = new Set();
  for (let i = 0; i < maxEntries; i++) indices.add(Math.round(i * step));
  return [...indices].sort((a, b) => a - b).map((i) => list[i]);
}

/**
 * Large catalogs (60+ reissues, compilations, singles) would make an
 * unusably long timeline. Favor full albums (trackCount > 3) over
 * singles/EPs as milestones — they better represent real "eras" —
 * then sample down to a readable set.
 */
function buildTimelineEras(albums, maxEntries = 10) {
  const dated = albums.filter((a) => a.releaseDate).sort((a, b) => new Date(a.releaseDate) - new Date(b.releaseDate));
  // Studio albums rarely exceed ~25 tracks; anthologies/box sets/deluxe comps usually do.
  // Preferring that range over raw "album" classification biases the sampled eras toward
  // genuine studio records instead of greatest-hits compilations, using only real track counts.
  const studioAlbums = dated.filter((a) => classifyAlbum(a) === 'album' && (a.trackCount || 0) <= 25);
  const fullAlbums = dated.filter((a) => classifyAlbum(a) === 'album');

  const pool = studioAlbums.length >= 4 ? studioAlbums : fullAlbums.length >= 4 ? fullAlbums : dated;
  return evenSample(pool, maxEntries);
}

let storyEntries = [];
let storyMountEl = null;

function renderStory(model) {
  const section = document.getElementById('storySection');
  const mount = document.getElementById('timelineMount');
  const dated = buildTimelineEras(model.albums.all);
  if (!dated.length) return;
  section.hidden = false;

  const entries = dated.map((album, i) => ({
    year: formatYear(album.releaseDate),
    title: album.name,
    subtitle: classifyAlbum(album) === 'single' ? 'Single release' : 'Album release',
    description:
      i === 0
        ? `${model.name}'s earliest release on record — where the catalog begins.`
        : i === dated.length - 1
        ? `The most recent chapter in ${model.name}'s discography so far.`
        : null,
    image: album.artwork,
    tag: i === 0 ? 'Debut' : i === dated.length - 1 ? 'Latest' : null,
  }));

  if (model.bioSummary) {
    entries.unshift({
      year: model.bioPublished ? formatYear(model.bioPublished) : entries[0].year,
      title: 'The story so far',
      subtitle: 'From the artist biography',
      description: model.bioSummary,
      image: null,
      tag: null,
    });
  }

  storyEntries = entries;
  storyMountEl = mount;
  renderTimeline(mount, entries);
}

/** Weaves real, dated Wikipedia biographical sentences into the existing album-era
 *  timeline once they arrive, re-sorted chronologically — the album eras already on
 *  screen don't move, they just get real career context alongside them. */
function mergeStoryMilestones(milestones) {
  if (!storyMountEl || !milestones.length) return;

  const milestoneEntries = milestones.slice(0, 6).map((m) => {
    const words = m.text.split(' ');
    const title = words.length > 7 ? `${words.slice(0, 7).join(' ')}…` : m.text;
    return {
      year: m.year,
      title,
      subtitle: 'Career milestone',
      description: m.text,
      image: null,
      tag: null,
    };
  });

  storyEntries = [...storyEntries, ...milestoneEntries].sort((a, b) => Number(a.year) - Number(b.year));
  storyMountEl.replaceChildren();
  renderTimeline(storyMountEl, storyEntries);

  const section = document.getElementById('storySection');
  const subtitle = document.getElementById('storySubtitle');
  section.hidden = false;
  if (subtitle) subtitle.textContent = 'A timeline built from real release history and career milestones.';
}

/* ---------------- Collaborators (parsed from real featured-artist credits) ---------------- */

async function renderCollaborators(model) {
  if (!model.collaborators.length) return [];

  const section = document.getElementById('collabSection');
  const grid = document.getElementById('collabGrid');
  section.hidden = false;

  const hydrated = await hydrateArtists(model.collaborators, { limit: 10 });
  grid.replaceChildren(
    ...hydrated.map((a) =>
      el('a', { class: 'collab-item', href: `artist.html?id=${a.id}&name=${encodeURIComponent(a.name)}` }, [
        el('div', { class: 'collab-item__avatar' }, [lazyImage(a.artwork, a.name)]),
        el('div', { class: 'collab-item__name' }, a.name),
      ])
    )
  );
  if (!hydrated.length) {
    section.hidden = true;
    return [];
  }
  return hydrated.map((a) => a.name);
}

/** Unhides a rail section and fills it with a shimmer placeholder immediately, before its
 *  data has even started resolving — the corresponding render function below replaces
 *  this in place (or hides the section again if the lookup comes back empty). */
function showRailSkeleton(sectionId, title, subtitle, count = 6) {
  const section = document.getElementById(sectionId);
  section.hidden = false;
  section.replaceChildren(skeletonRailSection(title, subtitle, { count }));
}

/* ---------------- Similar / fans also like ---------------- */

async function renderSimilar(model, collaboratorNames = []) {
  const withReasons = await getArtistRecommendations(model.name, { limit: 12, collaboratorNames }).catch(() => []);
  const similarSection = document.getElementById('similarSection');
  const fansSection = document.getElementById('fansAlsoSection');

  if (!withReasons.length) {
    // The skeleton was shown optimistically before this resolved — nothing came back, so
    // both sections collapse rather than leaving shimmer placeholders on screen.
    similarSection.hidden = true;
    fansSection.hidden = true;
    return [];
  }

  const first = withReasons.slice(0, 6);
  const second = withReasons.slice(6, 12);

  similarSection.replaceChildren(
    railSection(
      'Similar artists',
      `If you like ${model.name}…`,
      first.map(({ artist, reason }) => artistCard(artist, { rail: true, reason }))
    )
  );
  // railSection()'s content carries a scroll-reveal class that only ever fades in once
  // observeReveals() has scanned it — without this call the section stays permanently at
  // opacity 0, present in the DOM but invisible to the user.
  observeReveals(similarSection);

  if (second.length) {
    fansSection.hidden = false;
    fansSection.append(
      railSection(
        'Fans also like',
        `People who listen to ${model.name} also enjoy…`,
        second.map(({ artist, reason }) => artistCard(artist, { rail: true, reason }))
      )
    );
    observeReveals(fansSection);
  } else {
    fansSection.hidden = true;
  }

  return withReasons.map(({ artist }) => artist.name);
}

/** "Artists with similar genres/vibes" — a broader, direct genre connection, excluding
 *  anyone already shown in Similar Artists/Fans Also Like/Collaborators above so this rail
 *  adds real range instead of repeating the same names under a new heading. */
async function renderSameGenre({ genre, excludeNames = [] }) {
  const section = document.getElementById('sameGenreSection');
  if (!genre) {
    section.hidden = true;
    return [];
  }
  const withReasons = await getGenreRecommendations(genre, excludeNames, 8).catch(() => []);
  if (!withReasons.length) {
    section.hidden = true;
    return [];
  }

  section.replaceChildren(
    railSection(
      'Same genre',
      `More of the ${genre} sound`,
      withReasons.map(({ artist, reason }) => artistCard(artist, { rail: true, reason }))
    )
  );
  observeReveals(section);
  return withReasons.map(({ artist }) => artist.name);
}

/** "Hidden gems" — genuinely lesser-known artists related to this one, sourced from
 *  editorially-curated mood deep-cuts rather than the main scoring engine (see
 *  getHiddenGemRecommendations), excluding anyone already shown above so this rail adds
 *  real range instead of repeating familiar names. */
async function renderHiddenGems(model, excludeNames = []) {
  const section = document.getElementById('hiddenGemsSection');
  const gems = await getHiddenGemRecommendations(model.name, { limit: 8, excludeNames }).catch(() => []);
  if (!gems.length) {
    section.hidden = true;
    return;
  }

  section.replaceChildren(
    railSection(
      'Hidden gems',
      `Lesser-known picks worth the first listen`,
      gems.map(({ artist, reason }) => artistCard(artist, { rail: true, reason }))
    )
  );
  observeReveals(section);
}

/* ---------------- Deep enrichment (background, upgrades in place) ---------------- */

/** Promotes a real Wikipedia photo in over the blurred album-art collage — a genuine
 *  photo is always the more premium, more accurate hero visual when one exists. */
function upgradeHeroPhoto(url, name) {
  const photo = document.getElementById('artistHeroPhoto');
  const collage = document.getElementById('artistCollage');
  if (!photo) return;
  photo.src = url;
  photo.alt = name;
  photo.hidden = false;
  collage?.classList.add('is-replaced');
  applyAmbientAccent(url);

  const avatarImg = document.querySelector('#artistPortrait img');
  if (avatarImg) avatarImg.src = url;
}

/** Replaces the fast-path synthesized "Overview" with real Wikipedia prose — only when
 *  we didn't already have an editorial Last.fm biography on screen, so nothing the user
 *  may have already started reading gets swapped out from under them. */
function upgradeBioText(text) {
  const panel = document.querySelector('#bioSection .bio-panel');
  const bioText = document.querySelector('#bioSection #bioText');
  const eyebrow = document.querySelector('#bioSection .eyebrow');
  if (!panel || !bioText) return;

  bioText.textContent = text;
  bioText.classList.remove('is-expanded');
  if (eyebrow) eyebrow.textContent = 'Biography';

  if (!panel.querySelector('#bioToggle')) {
    const toggle = el('button', { class: 'bio-panel__toggle', id: 'bioToggle' }, 'Read more');
    bioText.after(toggle);
    toggle.addEventListener('click', () => {
      const expanded = bioText.classList.toggle('is-expanded');
      toggle.textContent = expanded ? 'Read less' : 'Read more';
    });
  }
}

/** Adds real, verbatim award/chart-mention sentences pulled from the Wikipedia article,
 *  merged in alongside (never duplicating) anything already extracted from Last.fm. */
function appendRecognition(lines) {
  const panel = document.querySelector('#bioSection .bio-panel');
  if (!panel || !lines.length) return;

  let block = panel.querySelector('.bio-panel__recognition');
  const existing = new Set([...panel.querySelectorAll('.bio-panel__recognition-item')].map((n) => n.textContent));
  const fresh = lines.filter((l) => !existing.has(`“${l}”`)).slice(0, 2);
  if (!fresh.length) return;

  if (!block) {
    block = el('div', { class: 'bio-panel__recognition' });
    panel.append(block);
  }
  fresh.forEach((line) => block.append(el('p', { class: 'bio-panel__recognition-item' }, `“${line}”`)));
}

async function renderInfluences(names) {
  const section = document.getElementById('influencesSection');
  const hydrated = await hydrateArtists(names, { limit: 6 }).catch(() => []);
  if (!hydrated.length) return;
  section.hidden = false;
  section.append(
    railSection(
      'Musical influences',
      'Artists cited as an influence on their sound, via Wikidata',
      hydrated.map((a) => artistCard(a, { rail: true }))
    )
  );
  observeReveals(section);
}

/**
 * Applies tier-3 MusicBrainz + Wikipedia/Wikidata enrichment once it resolves. Every piece
 * is optional and only ever upgrades content that's already rendered from tiers 1–2;
 * nothing here can leave a section broken or blank.
 */
function applyDeepEnrichment(model, deep) {
  if (deep.wikiSummary?.image) upgradeHeroPhoto(deep.wikiSummary.image, model.name);
  if (model.bioSource !== 'lastfm' && deep.wikiSummary?.extract) upgradeBioText(deep.wikiSummary.extract);
  if (deep.achievements?.length) appendRecognition(deep.achievements);
  if (deep.milestones?.length) mergeStoryMilestones(deep.milestones);
  if (deep.wikiSummary?.wikidataId && deep.influences?.length) renderInfluences(deep.influences);

  if (deep.verifiedStudioAlbumKeys && deep.verifiedStudioAlbumKeys.size >= 2) {
    mbVerifiedAlbumKeys = deep.verifiedStudioAlbumKeys;
    const activeFilter = document.querySelector('#discogTabs .chip.is-active')?.dataset.filter;
    if (repaintDiscography && activeFilter === 'album') repaintDiscography('album');
  }
}
