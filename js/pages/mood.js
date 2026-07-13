import { renderNavbar } from '../components/navbar.js';
import { renderFooter } from '../components/footer.js';
import { mountNowPlayingBar } from '../components/player.js';
import { artistCard, albumCard, skeletonArtistCard, skeletonAlbumCard } from '../components/cards.js';
import { trackRow } from '../components/trackRow.js';
import { el } from '../core/dom.js';
import { getParam, whenIdle } from '../core/utils.js';
import { MOODS, getMood } from '../data/moods.js';
import { getMoodArtistsAndAlbums, getMoodSongs, getHiddenGemsForMood } from '../core/discovery.js';
import { bucketAndShuffle, weightedShuffle } from '../core/blend.js';
import { icon } from '../components/icons.js';
import { reasonForMood } from '../data/reasons.js';
import { installErrorBoundary } from '../core/errorBoundary.js';

installErrorBoundary();
renderNavbar('mood');
renderFooter();
mountNowPlayingBar();

const moodId = getParam('mood');

if (moodId) {
  renderMoodDetail(moodId);
} else {
  renderMoodList();
}

function renderMoodList() {
  const grid = document.getElementById('moodBigGrid');
  grid.replaceChildren(
    ...MOODS.map((mood) =>
      el(
        'a',
        {
          class: 'mood-big-card',
          href: `mood.html?mood=${mood.id}`,
          style: `background: linear-gradient(155deg, ${mood.gradient[0]}, ${mood.gradient[1]})`,
        },
        [
          el('div', { class: 'mood-big-card__title' }, mood.label),
          el('div', { class: 'mood-big-card__desc' }, mood.description),
        ]
      )
    )
  );
}

async function renderMoodDetail(id) {
  const mood = getMood(id);
  const main = document.getElementById('moodMain');

  if (!mood) {
    main.innerHTML = `
      <div class="container section state-panel">
        <h2 class="display-3">Mood not found</h2>
        <a href="mood.html" class="btn btn--primary" style="margin-top:16px">Browse moods</a>
      </div>`;
    return;
  }

  document.title = `${mood.label} — RJMusic`;

  main.innerHTML = `
    <section class="mood-detail-hero">
      <div class="mood-detail-hero__bg" style="background: linear-gradient(155deg, ${mood.gradient[0]}, ${mood.gradient[1]})"></div>
      <div class="container">
        <a href="mood.html" class="mood-detail-hero__back">${icon('chevronLeft', 'icon')} All moods</a>
        <p class="eyebrow">Mood</p>
        <h1 class="display-1">${mood.label}</h1>
        <p class="body-lg mood-detail-hero__desc">${mood.description}</p>
      </div>
    </section>
    <div class="container">
      <section class="section" id="moodArtistsSection"></section>
      <section class="section" id="moodSongsSection"></section>
      <section class="section" id="moodAlbumsSection"></section>
      <section class="section" id="moodGemsSection"></section>
      <section class="section section--tight" id="moodRelatedSection"></section>
    </div>
  `;

  // Skeletons paint immediately (see loadMoodArtistsAndAlbums/loadMoodSongs below); real
  // content streams in as each artist/track resolves instead of waiting on the full batch,
  // and a warm cache (see core/discovery.js) skips the network entirely on a repeat visit.
  // Hidden gems + related moods are secondary, so they wait for browser idle time.
  loadMoodArtistsAndAlbums(mood);
  loadMoodSongs(mood);
  whenIdle(() => {
    loadMoodGems(mood);
    renderRelatedMoods(mood);
  });
}

/** "Popular picks" + "Albums for this mood" — built from a single fetch pass per artist
 *  (see getMoodArtistsAndAlbums), so the album rail costs nothing beyond the artist grid
 *  it's already paying for. Both sections stream in together as each artist resolves. */
async function loadMoodArtistsAndAlbums(mood) {
  const artistsSection = document.getElementById('moodArtistsSection');
  artistsSection.append(
    el('div', { class: 'section__head' }, [
      el('div', { class: 'section__title' }, [
        el('h2', { class: 'display-3' }, 'Popular picks'),
        el('p', { class: 'text-faint' }, `Artists people actually reach for when they want ${mood.label.toLowerCase()}.`),
      ]),
    ]),
    el('div', { class: 'grid grid--artists', id: 'moodArtistsGrid' }, Array.from({ length: 8 }, () => skeletonArtistCard()))
  );

  const albumsSection = document.getElementById('moodAlbumsSection');
  albumsSection.append(
    el('div', { class: 'section__head' }, [el('h2', { class: 'display-3' }, `Albums for ${mood.label}`)]),
    el('div', { class: 'rail', id: 'moodAlbumsRail' }, Array.from({ length: 6 }, () => skeletonAlbumCard(true)))
  );

  const artistsGrid = document.getElementById('moodArtistsGrid');
  const albumsRail = document.getElementById('moodAlbumsRail');
  let artistSlotsCleared = false;
  let albumSlotsCleared = false;
  const seenAlbumIds = new Set();

  const paintArtist = (artist) => {
    if (!artistSlotsCleared) {
      artistsGrid.replaceChildren();
      artistSlotsCleared = true;
    }
    artistsGrid.append(artistCard(artist, { reason: reasonForMood(mood.label) }));
  };

  const paintAlbums = (studioAlbums) => {
    const picks = studioAlbums.slice(-2).filter((a) => a.artwork && !seenAlbumIds.has(a.id));
    if (!picks.length) return;
    if (!albumSlotsCleared) {
      albumsRail.replaceChildren();
      albumSlotsCleared = true;
    }
    picks.forEach((a) => {
      seenAlbumIds.add(a.id);
      albumsRail.append(albumCard(a, { rail: true }));
    });
  };

  const results = await getMoodArtistsAndAlbums(mood, {
    onEach: ({ artist, studioAlbums }) => {
      paintArtist(artist);
      paintAlbums(studioAlbums);
    },
  }).catch(() => []);

  // Cache hit (or nothing streamed for some other reason) — paint a fresh subset of the
  // full (larger) cached pool now, instead of literally everything every time. `seedArtists`
  // is already mainstream-first, so earlier entries score higher and are more likely to
  // lead — but bucketAndShuffle means a repeat visit doesn't show the exact same lineup in
  // the exact same order, all at zero extra network cost since the pool is already cached.
  if (!artistSlotsCleared) {
    const displayCount = Math.min(14, results.length);
    const picked = bucketAndShuffle(
      results.map((r, i) => ({ ...r, key: r.artist.id, blendScore: 1 - i / Math.max(results.length, 1) })),
      { score: (r) => r.blendScore, isMainstream: (r) => r.blendScore > 0.5, limit: displayCount }
    );

    artistsGrid.replaceChildren();
    if (picked.length) picked.forEach(({ artist }) => artistsGrid.append(artistCard(artist, { reason: reasonForMood(mood.label) })));
    else artistsSection.hidden = true;

    if (!albumSlotsCleared) {
      albumsRail.replaceChildren();
      const albums = picked.flatMap((r) => r.studioAlbums.slice(-2).filter((a) => a.artwork));
      if (albums.length) albums.forEach((a) => albumsRail.append(albumCard(a, { rail: true })));
      else albumsSection.hidden = true;
    }
    return;
  }
  if (!albumSlotsCleared) {
    albumsRail.replaceChildren();
    const albums = results.flatMap((r) => r.studioAlbums.slice(-2).filter((a) => a.artwork));
    if (albums.length) albums.forEach((a) => albumsRail.append(albumCard(a, { rail: true })));
    else albumsSection.hidden = true;
  }
}

/** "Songs for this mood" — real, playable studio tracks that stream in as they're found. */
async function loadMoodSongs(mood) {
  const section = document.getElementById('moodSongsSection');
  section.append(
    el('div', { class: 'section__head' }, [el('h2', { class: 'display-3' }, `Songs for ${mood.label}`)]),
    el('div', { class: 'results-list glass', id: 'moodSongsList', style: 'padding:8px' }, [
      el('p', { class: 'text-faint', style: 'padding:16px' }, 'Finding tracks…'),
    ])
  );

  const list = document.getElementById('moodSongsList');
  let slotsCleared = false;
  let count = 0;

  const songs = await getMoodSongs(mood, {
    limit: 12,
    onEach: (track) => {
      if (!slotsCleared) {
        list.replaceChildren();
        slotsCleared = true;
      }
      count += 1;
      list.append(trackRow(track, { index: count, showArt: true, showAlbum: true }));
    },
  }).catch(() => []);

  if (!slotsCleared) {
    if (!songs.length) {
      section.hidden = true;
      return;
    }
    list.replaceChildren(...songs.map((t, i) => trackRow(t, { index: i + 1, showArt: true, showAlbum: true })));
  }
}

/** "Hidden gems" — genuinely lesser-known artists (curated deep cuts + Last.fm tag data),
 *  never a re-run of the same mainstream names shown above. */
async function loadMoodGems(mood) {
  const section = document.getElementById('moodGemsSection');
  section.append(
    el('div', { class: 'section__head' }, [
      el('div', { class: 'section__title' }, [
        el('h2', { class: 'display-3' }, 'Hidden gems'),
        el('p', { class: 'text-faint' }, `Lesser-known artists worth the ${mood.label.toLowerCase()} playlist.`),
      ]),
    ]),
    el('div', { class: 'grid grid--artists', id: 'moodGemsGrid' }, Array.from({ length: 6 }, () => skeletonArtistCard()))
  );

  // Fetches (and caches) a larger pool than what's shown — a fresh weighted shuffle each
  // visit means repeat views surface different gems without paying for another lookup.
  const pool = await getHiddenGemsForMood(mood, 18).catch(() => []);
  const gems = weightedShuffle(pool).slice(0, 8);
  const gridEl = document.getElementById('moodGemsGrid');
  if (!gems.length) {
    gridEl.replaceChildren(el('p', { class: 'text-faint' }, 'No extra picks available right now — try the artists above.'));
    return;
  }
  gridEl.replaceChildren(...gems.map((a) => artistCard(a, { reason: 'Hidden gem' })));
}

/** "Similar vibes" — cross-links to adjacent moods, so exploration doesn't dead-end here. */
function renderRelatedMoods(mood) {
  const related = (mood.relatedMoods || []).map((id) => getMood(id)).filter(Boolean);
  if (!related.length) return;

  const section = document.getElementById('moodRelatedSection');
  section.append(
    el('div', { class: 'section__head' }, [
      el('div', { class: 'section__title' }, [el('h2', { class: 'display-3' }, 'Similar vibes')]),
    ]),
    el(
      'div',
      { class: 'mood-grid' },
      related.map((m) =>
        el(
          'a',
          {
            class: 'mood-card',
            href: `mood.html?mood=${m.id}`,
            style: `background: linear-gradient(155deg, ${m.gradient[0]}, ${m.gradient[1]})`,
          },
          [el('div', { class: 'mood-card__title' }, m.label), el('div', { class: 'mood-card__desc' }, m.description)]
        )
      )
    )
  );
}
