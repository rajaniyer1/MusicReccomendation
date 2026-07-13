import { renderNavbar } from '../components/navbar.js';
import { renderFooter } from '../components/footer.js';
import { mountNowPlayingBar } from '../components/player.js';
import { attachSearchSuggest } from '../components/searchSuggest.js';
import { artistCard, albumCard, skeletonArtistCard, skeletonAlbumCard } from '../components/cards.js';
import { trackRow } from '../components/trackRow.js';
import { el, lazyImage } from '../core/dom.js';
import { getParam, escapeHtml, whenIdle } from '../core/utils.js';
import { addSearchHistory } from '../core/storage.js';
import { searchArtists, searchAlbums, searchSongs } from '../api/itunes.js';
import { hydrateArtists } from '../core/discovery.js';
import { icon } from '../components/icons.js';
import { installErrorBoundary } from '../core/errorBoundary.js';

installErrorBoundary();
renderNavbar('search');
renderFooter();
mountNowPlayingBar();

const input = document.getElementById('searchInput');
const clearBtn = document.getElementById('searchClear');
const suggestPanel = document.getElementById('searchSuggest');
const resultsMount = document.getElementById('searchResults');
const tabs = document.getElementById('searchTabs');

attachSearchSuggest({ input, clearBtn, panel: suggestPanel });

document.getElementById('searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  runSearch(input.value.trim());
});

tabs.addEventListener('click', (e) => {
  const btn = e.target.closest('.tab');
  if (!btn) return;
  [...tabs.children].forEach((t) => t.classList.toggle('is-active', t === btn));
  renderResults(lastResults, btn.dataset.tab);
});

let lastResults = { artists: [], albums: [], songs: [] };
let stillLookingTimer = null;

function skeletonState() {
  const statusLine = el('p', { class: 'text-faint', id: 'searchStatusLine', style: 'padding:4px 0 12px' });
  resultsMount.replaceChildren(
    statusLine,
    el('div', { class: 'results-group' }, [
      el('div', { class: 'results-group__title' }, 'Artists'),
      el('div', { class: 'grid grid--artists' }, Array.from({ length: 6 }, () => skeletonArtistCard())),
    ]),
    el('div', { class: 'results-group' }, [
      el('div', { class: 'results-group__title' }, 'Albums'),
      el('div', { class: 'grid grid--albums' }, Array.from({ length: 6 }, () => skeletonAlbumCard())),
    ])
  );

  // The catalog API is real and occasionally slow under rate-limiting (see
  // api/throttle.js) — after a few seconds, say so explicitly rather than leaving a bare
  // skeleton on screen with no feedback, which reads as broken even while it's still
  // genuinely working (the built-in retry logic keeps trying in the background).
  clearTimeout(stillLookingTimer);
  stillLookingTimer = setTimeout(() => {
    const line = document.getElementById('searchStatusLine');
    if (line) line.textContent = 'Still looking — the catalog is taking a bit longer than usual…';
  }, 4000);
}

function emptyState(term) {
  resultsMount.replaceChildren(
    el('div', { class: 'state-panel' }, [
      el('span', { class: 'icon-lg', html: icon('search') }),
      el('h3', { class: 'display-3' }, `No results for "${escapeHtml(term)}"`),
      el('p', { class: 'text-faint' }, 'Try a different spelling, or search for a genre, mood or era instead.'),
    ])
  );
}

/** Shown only when every source failed (not just "no matches") — always leaves a
 *  way forward instead of a dead end, and never blames the whole search service
 *  for what's usually a single dropped request. */
function retryState(term) {
  const panel = el('div', { class: 'state-panel' }, [
    el('span', { class: 'icon-lg', html: icon('search') }),
    el('h3', { class: 'display-3' }, 'Having trouble reaching the catalog'),
    el('p', { class: 'text-faint' }, 'This is usually temporary. Give it another try.'),
    el('button', { class: 'btn btn--primary', style: 'margin-top:16px' }, 'Try again'),
  ]);
  panel.querySelector('button').addEventListener('click', () => runSearch(term));
  resultsMount.replaceChildren(panel);
}

function idleState() {
  resultsMount.replaceChildren(
    el('div', { class: 'state-panel' }, [
      el('span', { class: 'icon-lg', html: icon('compass') }),
      el('h3', { class: 'display-3' }, 'Start exploring'),
      el('p', { class: 'text-faint' }, 'Search for any artist, album or song to begin.'),
    ])
  );
}

/**
 * iTunes' artist-search endpoint never returns artwork (only album/song lookups do), so a
 * raw search result renders with a blank avatar. Rather than block the whole results grid
 * on a second network round-trip per artist, paint names immediately and stream real
 * artwork in as each artist gets hydrated — same progressive-upgrade pattern as Mood pages.
 * Deferred behind `whenIdle` so it never competes with the 3 primary search calls for
 * request-queue priority during the window latency matters most.
 */
function hydrateArtistArtwork(artists, gridEl) {
  whenIdle(() => {
    hydrateArtists(
      artists.map((a) => a.name),
      {
        limit: artists.length,
        onEach: (hydrated) => {
          if (!hydrated.artwork) return;
          const card = [...gridEl.querySelectorAll('.artist-card')].find((c) => c.getAttribute('href')?.includes(`id=${hydrated.id}&`));
          const artSlot = card?.querySelector('.artist-card__art');
          if (artSlot) artSlot.replaceChildren(lazyImage(hydrated.artwork, hydrated.name));
        },
      }
    ).catch(() => {});
  });
}

function discoveryUrl(artist) {
  return `discovery.html?id=${artist.id}&name=${encodeURIComponent(artist.name)}`;
}

function renderResults(data, tab) {
  const { artists, albums, songs } = data;
  const groups = [];

  if ((tab === 'all' || tab === 'artist') && artists.length) {
    const artistsGrid = el('div', { class: 'grid grid--artists' }, artists.map((a) => artistCard(a, { href: discoveryUrl(a) })));
    groups.push(
      el('div', { class: 'results-group' }, [
        el('div', { class: 'results-group__title' }, `Artists · ${artists.length}`),
        // Picking an artist leads to the Discovery page first — recommendations are the
        // primary workflow here, not an afterthought on the profile page.
        artistsGrid,
      ])
    );
    hydrateArtistArtwork(artists, artistsGrid);
  }
  if ((tab === 'all' || tab === 'album') && albums.length) {
    groups.push(
      el('div', { class: 'results-group' }, [
        el('div', { class: 'results-group__title' }, `Albums · ${albums.length}`),
        el('div', { class: 'grid grid--albums' }, albums.map((a) => albumCard(a))),
      ])
    );
  }
  if ((tab === 'all' || tab === 'song') && songs.length) {
    groups.push(
      el('div', { class: 'results-group' }, [
        el('div', { class: 'results-group__title' }, `Songs · ${songs.length}`),
        el(
          'div',
          { class: 'results-list glass', style: 'padding:8px' },
          songs.map((s) => trackRow(s, { showArt: true, showAlbum: true }))
        ),
      ])
    );
  }

  if (!groups.length) return emptyState(input.value.trim());
  resultsMount.replaceChildren(...groups);
}

/**
 * Each entity type is searched independently and rendered as soon as it resolves —
 * a dropped request for one (rate limit, flaky connection) degrades that one slot
 * to empty instead of taking artists/albums/songs down together. Only when *every*
 * source fails do we show a distinct, retriable state instead of pretending there
 * were simply no matches.
 */
async function runSearch(term) {
  if (!term) return idleState();
  input.value = term;
  addSearchHistory(term);
  history.replaceState(null, '', `search.html?q=${encodeURIComponent(term)}`);
  skeletonState();

  const settled = await Promise.allSettled([searchArtists(term, 12), searchAlbums(term, 12), searchSongs(term, 12)]);
  const [artistsR, albumsR, songsR] = settled;
  const allFailed = settled.every((r) => r.status === 'rejected');

  if (allFailed) return retryState(term);

  lastResults = {
    artists: artistsR.status === 'fulfilled' ? artistsR.value : [],
    albums: albumsR.status === 'fulfilled' ? albumsR.value : [],
    songs: songsR.status === 'fulfilled' ? songsR.value : [],
  };
  const activeTab = tabs.querySelector('.tab.is-active')?.dataset.tab || 'all';
  renderResults(lastResults, activeTab);
}

const initialQuery = getParam('q');
if (initialQuery) runSearch(initialQuery);
else idleState();
