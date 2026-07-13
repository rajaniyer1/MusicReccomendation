import { renderNavbar } from '../components/navbar.js';
import { renderFooter } from '../components/footer.js';
import { mountNowPlayingBar, playPreview, onPlayStateChange } from '../components/player.js';
import { trackRow } from '../components/trackRow.js';
import { icon } from '../components/icons.js';
import { el, lazyImage } from '../core/dom.js';
import { getParam, formatDate, whenIdle } from '../core/utils.js';
import { applyAmbientAccent } from '../core/color.js';
import { toggleFavoriteAlbum, isFavoriteAlbum, addRecentlyViewed } from '../core/storage.js';
import { showToast } from '../components/toast.js';
import { getAlbumWithTracks, getArtistAlbums } from '../api/itunes.js';
import { getAlbumInfo, getArtistInfo } from '../api/lastfm.js';
import { hydrateArtist } from '../core/discovery.js';
import { getArtistRecommendations, getSongRecommendations, albumsFromArtistRecs } from '../core/recommend.js';
import { installErrorBoundary } from '../core/errorBoundary.js';

// UI/UX layout pass only — every data call below (itunes.js/lastfm.js/recommend.js) is
// unchanged from before; only how the results are laid out and rendered has changed.

installErrorBoundary();
renderNavbar('album');
renderFooter();
mountNowPlayingBar();

const albumId = getParam('id');

if (!albumId) {
  document.getElementById('albumMain').innerHTML = `
    <div class="container section state-panel">
      <h2 class="display-3">No album selected</h2>
      <a href="search.html" class="btn btn--primary" style="margin-top:16px">Search RJMusic</a>
    </div>`;
  throw new Error('Missing album id');
}

boot();

async function boot() {
  const { album, tracks } = await getAlbumWithTracks(albumId);
  if (!album) {
    document.getElementById('albumMain').innerHTML = `
      <div class="container section state-panel">
        <h2 class="display-3">Album not found</h2>
        <p class="text-faint">It may have been removed from the catalog.</p>
        <a href="search.html" class="btn btn--primary" style="margin-top:16px">Search RJMusic</a>
      </div>`;
    return;
  }

  document.title = `${album.name} — RJMusic`;

  // Primary: hero art/info, then the tracklist — the actual reason someone opened this
  // page — then the sidebar's "instant" cards (facts already in hand, no extra network).
  renderHero(album, tracks);
  renderTracklist(tracks);
  renderAlbumDetailsCard(album, tracks);
  renderArtistInfoCardBase(album);

  // Skeleton placeholders — same tile shape as the real content, so the sidebar's height
  // doesn't jump once real data replaces them, and it's visibly clear more is coming
  // rather than the cards just sitting empty while their network round-trip is in flight.
  document.getElementById('similarAlbumsBody').replaceChildren(...Array.from({ length: 4 }, () => skeletonTile()));
  document.getElementById('youMayAlsoLikeBody').replaceChildren(...Array.from({ length: 4 }, () => skeletonTile()));
  document.getElementById('continueListeningRail').replaceChildren(...Array.from({ length: 6 }, () => skeletonSongTile()));
  document.getElementById('continueListeningSection').hidden = false;

  addRecentlyViewed({ type: 'album', id: album.id, name: album.name, artwork: album.artwork, subtitle: album.artistName });

  // Recommendation cards cost several extra network round-trips and should never compete
  // with the tracklist/facts above for request-queue priority — deferred to idle time.
  whenIdle(() => {
    renderArtistInfoCardExtras(album);
    renderRecommendationCards(album);
    renderContinueListening(album, tracks);
  });
}

function renderHero(album, tracks) {
  document.getElementById('albumArt').classList.remove('skeleton');
  document.getElementById('albumArt').append(lazyImage(album.artwork, album.name, '', { eager: true }));
  document.getElementById('albumHeroBg').style.backgroundImage = album.artwork ? `url(${album.artwork})` : '';
  document.getElementById('albumType').textContent = tracks.length <= 3 ? 'Single' : 'Album';
  document.getElementById('albumName').textContent = album.name;
  document.getElementById('albumArtistName').textContent = album.artistName;
  document.getElementById('albumArtistLink').href = `artist.html?id=${album.artistId}&name=${encodeURIComponent(album.artistName)}`;

  const meta = document.getElementById('albumMeta');
  const bits = [];
  if (album.releaseDate) bits.push(formatDate(album.releaseDate, { year: 'numeric', month: 'long', day: 'numeric' }));
  if (tracks.length) bits.push(`${tracks.length} track${tracks.length === 1 ? '' : 's'}`);
  if (album.genre) bits.push(album.genre);
  meta.replaceChildren(...bits.map((b) => el('span', {}, b)));

  if (album.artwork) applyAmbientAccent(album.artwork);

  const playBtn = document.getElementById('playAlbumBtn');
  const firstPreviewable = tracks.find((t) => t.previewUrl);
  if (!firstPreviewable) {
    playBtn.disabled = true;
    playBtn.querySelector('span').textContent = 'No preview available';
  } else {
    playBtn.addEventListener('click', () => {
      playPreview(firstPreviewable);
      document.getElementById('tracklistSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  const favBtn = document.getElementById('favoriteAlbumBtn');
  const setFavState = (active) => favBtn.classList.toggle('is-active', active);
  setFavState(isFavoriteAlbum(album.id));
  favBtn.addEventListener('click', () => {
    const nowActive = toggleFavoriteAlbum({ id: album.id, name: album.name, artwork: album.artwork, artistName: album.artistName });
    setFavState(nowActive);
    showToast(nowActive ? `Saved ${album.name} to your library` : `Removed ${album.name} from your library`, {
      icon: nowActive ? 'heart' : 'check',
    });
  });
}

function renderTracklist(tracks) {
  const mount = document.getElementById('tracklist');
  if (!tracks.length) {
    mount.replaceChildren(el('p', { class: 'text-faint', style: 'padding:16px' }, 'No tracks found for this album.'));
    return;
  }
  mount.replaceChildren(...tracks.map((t, i) => trackRow(t, { index: i + 1 })));
}

/* ---------------- Sidebar cards ---------------- */

function factRow(label, value) {
  return el('div', { class: 'album-card-info__fact' }, [
    el('span', { class: 'album-card-info__fact-label' }, label),
    el('span', { class: 'album-card-info__fact-value' }, value),
  ]);
}

/** A small square/round art tile for the sidebar's horizontal-scroll rows — the same
 *  art-on-top, label-below tile pattern used by rail cards elsewhere in the app, just
 *  sized for a narrow sidebar column instead of a full-width rail. */
function scrollTile({ href, art, name, subtitle, round = false }) {
  return el('a', { class: 'album-card-info__tile', href }, [
    el('div', { class: `album-card-info__tile-art ${round ? 'is-round' : ''}`.trim() }, [lazyImage(art, name)]),
    el('strong', {}, name),
    subtitle ? el('span', { class: 'album-card-info__tile-subtitle' }, subtitle) : null,
  ]);
}

/** Shimmer placeholder matching scrollTile()'s exact dimensions, so the sidebar card's
 *  height doesn't shift once real tiles replace it. */
function skeletonTile() {
  return el('div', { class: 'album-card-info__tile' }, [
    el('div', { class: 'skeleton album-card-info__tile-art' }),
    el('div', { class: 'skeleton skeleton--text', style: 'width:90%;margin-top:6px' }),
  ]);
}

/** "Album Details" — real facts already in hand (no extra network), upgraded in place with
 *  a real editorial summary (Last.fm) once it resolves, never blocking the facts above. */
function renderAlbumDetailsCard(album, tracks) {
  const body = document.getElementById('albumDetailsBody');
  const facts = [];
  if (album.releaseDate) facts.push(factRow('Released', formatDate(album.releaseDate, { year: 'numeric', month: 'long', day: 'numeric' })));
  facts.push(factRow('Tracks', String(tracks.length)));
  if (album.genre) facts.push(factRow('Genre', album.genre));
  if (album.copyright) facts.push(factRow('Label', album.copyright.replace(/^[©℗]\s*\d{4}\s*/, '')));
  if (album.price != null) facts.push(factRow('Price', `$${Number(album.price).toFixed(2)}`));
  body.replaceChildren(...facts);

  getAlbumInfo(album.artistName, album.name)
    .then((info) => {
      if (!info?.summary) return;
      body.append(el('p', { class: 'album-card-info__desc' }, info.summary));
    })
    .catch(() => {});
}

/** "Artist Information" — a photo + quick facts immediately (photo backfilled from the
 *  artist's own art the same way every other card in the app does), upgraded with a real
 *  short biography and release count once those extra lookups resolve. */
function renderArtistInfoCardBase(album) {
  const body = document.getElementById('artistInfoBody');
  const photo = el('div', { class: 'album-card-info__artist-photo' }, [lazyImage(album.artwork, album.artistName)]);
  const facts = el('div', { class: 'album-card-info__artist-facts' }, [
    el('strong', {}, album.artistName),
    album.genre ? el('span', {}, album.genre) : null,
  ]);

  body.replaceChildren(
    el('div', { class: 'album-card-info__artist' }, [photo, facts]),
    el(
      'a',
      { class: 'album-card-info__link', href: `artist.html?id=${album.artistId}&name=${encodeURIComponent(album.artistName)}` },
      `View ${album.artistName}'s profile →`
    )
  );

  // A real artist photo (not just this one album's cover) backfills in as soon as it
  // resolves — same lightweight card-hydration pattern used for every artist card app-wide.
  hydrateArtist(album.artistName)
    .then((hydrated) => {
      if (!hydrated?.artwork) return;
      const img = lazyImage(hydrated.artwork, album.artistName);
      img.classList.add('fade-in');
      photo.replaceChildren(img);
    })
    .catch(() => {});

  // A short real biography, when Last.fm has one — inserted between the facts and the
  // profile link, never blocking either.
  getArtistInfo(album.artistName)
    .then((info) => {
      const text = info?.bioSummary || info?.bio;
      if (!text) return;
      const link = body.querySelector('.album-card-info__link');
      const bio = el('p', { class: 'album-card-info__bio fade-in' }, text);
      if (link) link.before(bio);
      else body.append(bio);
    })
    .catch(() => {});
}

async function renderArtistInfoCardExtras(album) {
  const artistAlbums = await getArtistAlbums(album.artistId, 20).catch(() => []);
  if (!artistAlbums.length) return;

  const body = document.getElementById('artistInfoBody');
  const link = body.querySelector('.album-card-info__link');
  const nodes = [factRow('Other releases', String(artistAlbums.length))];
  nodes.forEach((n) => n.classList.add('fade-in'));
  if (link) link.before(...nodes);
  else body.append(...nodes);
}

/** "Similar Albums" + "You May Also Like" — both derived from a *single*
 *  getArtistRecommendations() call (core/recommend.js, unchanged) instead of each card
 *  independently re-running the same Last.fm/tag/mood signal gathering: "Similar Albums"
 *  used to call getAlbumRecommendations(), which itself calls getArtistRecommendations()
 *  internally, while "You May Also Like" called getArtistRecommendations() again directly
 *  — two full recommendation-pool builds for the same artist on the same page load. Fetch
 *  once here, reuse the exported albumsFromArtistRecs() helper for the album side. */
async function renderRecommendationCards(album) {
  const albumsBody = document.getElementById('similarAlbumsBody');
  const artistsBody = document.getElementById('youMayAlsoLikeBody');

  // Requests the same 9-candidate headroom getAlbumRecommendations used internally before
  // (limit 6 + 3 buffer for artists whose catalog yields no studio album), so album pick
  // quality is unchanged even though it's now sourced from one shared call.
  const artistRecs = await getArtistRecommendations(album.artistName, { limit: 9 }).catch(() => []);

  if (!artistRecs.length) {
    albumsBody.replaceChildren(el('p', { class: 'album-card-info__empty' }, 'No similar albums found yet.'));
    artistsBody.replaceChildren(el('p', { class: 'album-card-info__empty' }, 'No related artists found yet.'));
    return;
  }

  artistsBody.replaceChildren(
    ...artistRecs
      .slice(0, 6)
      .map(({ artist }) =>
        scrollTile({ href: `artist.html?id=${artist.id}&name=${encodeURIComponent(artist.name)}`, art: artist.artwork, name: artist.name, round: true })
      )
  );
  artistsBody.classList.add('fade-in');

  const albumRecs = await albumsFromArtistRecs(artistRecs, 6).catch(() => []);
  albumsBody.replaceChildren(
    ...(albumRecs.length
      ? albumRecs.map(({ album: rec }) => scrollTile({ href: `album.html?id=${rec.id}`, art: rec.artwork, name: rec.name, subtitle: rec.artistName }))
      : [el('p', { class: 'album-card-info__empty' }, 'No similar albums found yet.')])
  );
  albumsBody.classList.add('fade-in');
}

/* ---------------- Continue Listening (horizontal carousel, below the layout) ---------------- */

function songTile(track, reason) {
  const tile = el('a', { class: 'song-tile', href: '#', title: reason || track.name }, [
    el('div', { class: 'song-tile__art' }, [
      lazyImage(track.artwork, track.name),
      el('div', { class: 'song-tile__play', html: icon('play') }),
    ]),
    el('div', { class: 'song-tile__title' }, [
      // Wrapped in its own span (not a bare text node) so it can truncate independently
      // of the fixed-size explicit badge beside it, same reasoning as .reason__text.
      el('span', { class: 'song-tile__title-text' }, track.name),
      track.explicit ? el('span', { class: 'track-row__explicit', title: 'Explicit' }, 'E') : null,
    ]),
    el('div', { class: 'song-tile__subtitle' }, track.artistName || ''),
  ]);

  tile.addEventListener('click', (e) => {
    e.preventDefault();
    if (track.previewUrl) playPreview(track);
  });

  onPlayStateChange((current, audio) => {
    tile.classList.toggle('is-playing', current?.id === track.id && !audio.paused);
    tile.querySelector('.song-tile__play').innerHTML = icon(current?.id === track.id && !audio.paused ? 'pause' : 'play');
  });

  return tile;
}

/** Shimmer placeholder matching songTile()'s exact dimensions, shown the moment the page
 *  loads (see boot()) so the carousel's shape is visible immediately instead of the
 *  section staying blank until the recommendation lookup resolves. */
function skeletonSongTile() {
  return el('div', { class: 'song-tile' }, [
    el('div', { class: 'skeleton song-tile__art' }),
    el('div', { class: 'skeleton skeleton--text', style: 'width:85%;margin-top:var(--sp-3)' }),
    el('div', { class: 'skeleton skeleton--text', style: 'width:55%' }),
  ]);
}

/** "Continue Listening" — real track-level similarity seeded off the album's first playable
 *  track (core/recommend.js, unchanged), resolved to actual iTunes previews so users can
 *  hear the connection immediately — shown as a horizontal carousel rather than a long
 *  vertical list, consistent with every other discovery rail in the app. */
async function renderContinueListening(album, tracks) {
  const section = document.getElementById('continueListeningSection');
  const seed = tracks.find((t) => t.previewUrl) || tracks[0];
  if (!seed) {
    section.hidden = true;
    return;
  }

  const withReasons = await getSongRecommendations(album.artistName, seed.name, 8).catch(() => []);
  if (!withReasons.length) {
    // The skeleton was shown optimistically in boot() before this resolved — nothing came
    // back, so the section collapses rather than leaving shimmer placeholders on screen.
    section.hidden = true;
    return;
  }

  document.getElementById('continueListeningSubtitle').textContent = `Tracks that share a sound with "${seed.name}".`;
  const rail = document.getElementById('continueListeningRail');
  rail.replaceChildren(...withReasons.map(({ track, reason }) => songTile(track, reason)));
  rail.classList.add('fade-in');
}
