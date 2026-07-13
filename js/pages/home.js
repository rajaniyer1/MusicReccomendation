import { renderNavbar } from '../components/navbar.js';
import { renderFooter } from '../components/footer.js';
import { mountNowPlayingBar } from '../components/player.js';
import { attachSearchSuggest } from '../components/searchSuggest.js';
import { artistCard, albumCard, skeletonArtistCard, skeletonAlbumCard } from '../components/cards.js';
import { observeReveals } from '../components/reveal.js';
import { el } from '../core/dom.js';
import { getSearchHistory, addSearchHistory } from '../core/storage.js';
import { pickRandom, sample, deferUntilVisible } from '../core/utils.js';
import { hydrateArtists, hydrateArtist, getRandomFeaturedAlbums } from '../core/discovery.js';
import {
  FEATURED_ARTISTS,
  TRENDING_ARTISTS,
  NEW_DISCOVERIES,
  HIDDEN_GEMS,
  FEATURED_ALBUM_ARTIST_POOL,
  randomSeedPool,
} from '../data/seeds.js';
import { MOODS } from '../data/moods.js';
import { installErrorBoundary } from '../core/errorBoundary.js';

installErrorBoundary();
renderNavbar('home');
renderFooter();
mountNowPlayingBar();

/* ---------------- Hero search ---------------- */

const heroInput = document.getElementById('heroSearchInput');
const heroClear = document.getElementById('heroSearchClear');
const heroSuggest = document.getElementById('heroSuggest');
attachSearchSuggest({ input: heroInput, clearBtn: heroClear, panel: heroSuggest });

document.getElementById('heroSearchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const term = heroInput.value.trim();
  if (!term) return;
  addSearchHistory(term);
  window.location.href = `search.html?q=${encodeURIComponent(term)}`;
});

/* ---------------- Random discovery ---------------- */

document.getElementById('randomDiscoveryBtn').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.querySelector('span').textContent = 'Finding something…';
  try {
    const name = pickRandom(randomSeedPool());
    const artist = await hydrateArtist(name);
    if (artist) {
      window.location.href = `artist.html?id=${artist.id}&name=${encodeURIComponent(artist.name)}`;
      return;
    }
  } catch {
    /* fall through to reset button below */
  }
  btn.disabled = false;
  btn.querySelector('span').textContent = 'Surprise me';
});

/* ---------------- Recently searched ---------------- */

function renderRecentlySearched() {
  const section = document.getElementById('recentlySearched');
  const history = getSearchHistory().slice(0, 8);
  if (!history.length) return;

  section.hidden = false;
  section.append(
    el('div', { class: 'section__head' }, [
      el('div', { class: 'section__title' }, [el('h2', { class: 'display-3' }, 'Recently searched')]),
    ]),
    el(
      'div',
      { class: 'rail' },
      history.map((h) =>
        el(
          'a',
          {
            class: 'chip',
            href: `search.html?q=${encodeURIComponent(h.term)}`,
          },
          h.term
        )
      )
    )
  );
}

/* ---------------- Rail loader helper ---------------- */

async function loadArtistRail(mountId, title, subtitle, names) {
  const section = document.getElementById(mountId);
  const head = el('div', { class: 'section__head' }, [
    el('div', { class: 'section__title' }, [
      el('h2', { class: 'display-3' }, title),
      el('p', { class: 'text-faint' }, subtitle),
    ]),
  ]);
  const rail = el('div', { class: 'rail' }, Array.from({ length: 6 }, () => skeletonArtistCard(true)));
  section.append(head, rail);

  const artists = await hydrateArtists(names, { limit: names.length });
  rail.replaceChildren(...artists.map((a) => artistCard(a, { rail: true })));
  if (!artists.length) rail.replaceChildren(el('p', { class: 'text-faint' }, 'Nothing to show right now — check your connection.'));
}

async function loadAlbumRail() {
  const section = document.getElementById('featuredAlbums');
  const head = el('div', { class: 'section__head' }, [
    el('div', { class: 'section__title' }, [
      el('h2', { class: 'display-3' }, 'Featured albums'),
      el('p', { class: 'text-faint' }, 'A fresh studio-album pick every visit.'),
    ]),
  ]);
  const rail = el('div', { class: 'rail' }, Array.from({ length: 6 }, () => skeletonAlbumCard(true)));
  section.append(head, rail);

  // Randomized on every load: one official studio album per artist, drawn from the
  // featured-artist pool — never a single, EP, compilation, or deluxe duplicate.
  const albums = await getRandomFeaturedAlbums(FEATURED_ALBUM_ARTIST_POOL, 6).catch(() => []);

  rail.replaceChildren(...albums.map((a) => albumCard(a, { rail: true })));
  if (!albums.length) rail.replaceChildren(el('p', { class: 'text-faint' }, 'Nothing to show right now — check your connection.'));
}

async function loadFeaturedArtists() {
  const section = document.getElementById('featuredArtists');
  const head = el('div', { class: 'section__head' }, [
    el('div', { class: 'section__title' }, [
      el('h2', { class: 'display-3' }, 'Featured artists'),
      el('p', { class: 'text-faint' }, 'Editorial picks worth starting your night with.'),
    ]),
  ]);
  const grid = el('div', { class: 'grid grid--artists' }, Array.from({ length: 6 }, () => skeletonArtistCard()));
  section.append(head, grid);

  const artists = await hydrateArtists(FEATURED_ARTISTS, { limit: FEATURED_ARTISTS.length });
  grid.replaceChildren(...artists.map((a) => artistCard(a)));
  if (!artists.length) grid.replaceChildren(el('p', { class: 'text-faint' }, 'Nothing to show right now — check your connection.'));
}

/* ---------------- Mood grid ---------------- */

function renderMoodGrid() {
  const grid = document.getElementById('moodGrid');
  grid.replaceChildren(
    ...sample(MOODS, 6).map((mood) =>
      el(
        'a',
        {
          class: 'mood-card',
          href: `mood.html?mood=${mood.id}`,
          style: `background: linear-gradient(155deg, ${mood.gradient[0]}, ${mood.gradient[1]})`,
        },
        [
          el('div', { class: 'mood-card__title' }, mood.label),
          el('div', { class: 'mood-card__desc' }, mood.description),
        ]
      )
    )
  );
}

/* ---------------- Boot ---------------- */

// Above-the-fold content loads immediately. Below-the-fold rails (trending,
// new discoveries, hidden gems) only fetch once the user actually scrolls
// near them — this is the single biggest lever on "unnecessary API
// requests": a visitor who never scrolls past the mood grid never triggers
// three extra rails' worth of network calls.
renderRecentlySearched();
renderMoodGrid();
loadFeaturedArtists();
loadAlbumRail();

deferUntilVisible(document.getElementById('trendingArtists'), () =>
  loadArtistRail('trendingArtists', 'Trending now', 'What everyone is circling back to.', TRENDING_ARTISTS)
);
deferUntilVisible(document.getElementById('newDiscoveries'), () =>
  loadArtistRail('newDiscoveries', 'New discoveries', 'Fresh voices worth the first listen.', NEW_DISCOVERIES)
);
deferUntilVisible(document.getElementById('hiddenGems'), () =>
  loadArtistRail('hiddenGems', 'Hidden gems', 'Slept-on artists that deserve louder speakers.', HIDDEN_GEMS)
);

// Reveal-on-scroll needs to (re)scan after async sections mount their content.
setTimeout(() => observeReveals(), 300);
window.addEventListener('load', () => observeReveals());
